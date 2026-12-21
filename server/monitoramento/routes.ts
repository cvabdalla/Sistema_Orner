import type { Express, NextFunction, Request, Response } from 'express';
import {
  clearBrandCaches,
  getAllConnectorStatuses,
  syncBrandFromServer,
} from './connectors.ts';
import type { ServerSolarBrand } from './connectors.ts';
import {
  deletePortalCredential,
  isDirectLoginBrand,
  savePortalCredential,
  verifyPortalCredentialCaller,
} from './credentialStore.ts';
import {
  fetchPlantArchitecture,
  fetchPlantHistory,
} from './plantDetails.ts';
import { extractUtilityBillFromFile } from './billExtractor.ts';
import { fetchAneelTariffsSnapshot } from './aneelTariffs.ts';
import {
  ALLOWED_BRANDS,
  ISO_DATE_REGEX,
  checkConnectorRateLimit,
  isAllowedBrand,
  isAllowedPeriod,
  parseSafeIdentifier,
} from './validation.ts';

function connectorRateLimit(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (!checkConnectorRateLimit(req.ip || 'local')) {
    res.status(429).json({
      ok: false,
      error:
        'Limite de requisições de sincronização atingido. Aguarde 1 minuto antes de tentar novamente.',
    });
    return;
  }
  next();
}

export function registerMonitoringRoutes(app: Express): void {
  // 1. Check which server-side connectors are active (vault + Secrets)
  app.get('/api/connectors/status', async (_req: Request, res: Response) => {
    try {
      const connectors = await getAllConnectorStatuses();
      const configuredCount = connectors.filter((c) => c.configured).length;
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ok: true,
        configuredCount,
        totalCount: connectors.length,
        connectors,
      });
    } catch (err) {
      console.error('[monitoramento/status]', err);
      res.status(500).json({
        ok: false,
        error: 'Erro interno ao consultar status das integrações.',
      });
    }
  });

  // 1b. Save & test direct-login portal credentials (APsystems EMA, SOLARMAN, GoodWe SEMS)
  app.post(
    '/api/connectors/credentials',
    connectorRateLimit,
    async (req: Request, res: Response) => {
      try {
        res.setHeader('Cache-Control', 'no-store');
        const caller = await verifyPortalCredentialCaller(req.headers);
        if (!caller.ok) {
          res.status(caller.status).json({ ok: false, error: caller.error });
          return;
        }

        const body = (req.body ?? {}) as {
          brand?: unknown;
          username?: unknown;
          password?: unknown;
        };

        if (!isDirectLoginBrand(body.brand)) {
          res.status(400).json({
            ok: false,
            error:
              'Esta integração utiliza chave de servidor e não aceita login direto por usuário e senha.',
          });
          return;
        }

        const username =
          typeof body.username === 'string' ? body.username.trim() : '';
        const password =
          typeof body.password === 'string' ? body.password : '';

        const saved = await savePortalCredential(body.brand, {
          username,
          password,
          updatedBy: caller.email,
        });

        if (!saved.ok) {
          res.status(400).json({ ok: false, error: saved.error });
          return;
        }

        clearBrandCaches(body.brand);
        const syncResult = await syncBrandFromServer(body.brand, {
          force: true,
        });

        res.json({
          ok: syncResult.ok,
          saved: true,
          persisted: saved.persisted,
          brand: body.brand,
          username: saved.username,
          updatedAt: saved.updatedAt,
          plantCount: syncResult.plants.length,
          syncedAt: syncResult.syncedAt,
          message: syncResult.message,
        });
      } catch (err) {
        console.error('[monitoramento/credentials/save]', err);
        res.status(500).json({
          ok: false,
          error: 'Erro interno ao salvar e validar a credencial do portal.',
        });
      }
    },
  );

  // 1c. Remove a saved direct-login portal credential (supports both ?brand= and /:brand)
  const handleDeleteCredential = async (req: Request, res: Response): Promise<void> => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const caller = await verifyPortalCredentialCaller(req.headers);
      if (!caller.ok) {
        res.status(caller.status).json({ ok: false, error: caller.error });
        return;
      }

      const brandParam =
        req.params.brand ??
        (typeof req.query.brand === 'string' ? req.query.brand : undefined);
      if (!isDirectLoginBrand(brandParam)) {
        res.status(400).json({
          ok: false,
          error: 'Integração inválida para remoção de credencial.',
        });
        return;
      }

      await deletePortalCredential(brandParam);
      clearBrandCaches(brandParam);

      res.json({
        ok: true,
        brand: brandParam,
        message: 'Credencial removida do cofre com sucesso.',
      });
    } catch (err) {
      console.error('[monitoramento/credentials/delete]', err);
      res.status(500).json({
        ok: false,
        error: 'Erro interno ao remover credencial.',
      });
    }
  };

  app.delete('/api/connectors/credentials', connectorRateLimit, handleDeleteCredential);
  app.delete('/api/connectors/credentials/:brand', connectorRateLimit, handleDeleteCredential);

  // 2. Test a single manufacturer OpenAPI connection from the server
  app.post(
    '/api/connectors/test/:brand',
    connectorRateLimit,
    async (req: Request, res: Response) => {
      try {
        const brandParam = req.params.brand;
        if (!isAllowedBrand(brandParam)) {
          res.status(400).json({
            ok: false,
            error:
              'Fabricante inválido. Use growatt, foxess, deye, apsystems, intelbras ou goodwe.',
          });
          return;
        }
        const result = await syncBrandFromServer(brandParam);
        res.json({
          ok: result.ok,
          brand: result.brand,
          configured: result.configured,
          plantCount: result.plants.length,
          syncedAt: result.syncedAt,
          message: result.message,
        });
      } catch (err) {
        console.error('[monitoramento/test]', err);
        res.status(500).json({
          ok: false,
          error: 'Erro interno ao testar o conector do fabricante.',
        });
      }
    },
  );

  // 3. Synchronize configured manufacturer portals and return normalized plants
  app.post(
    '/api/connectors/sync',
    connectorRateLimit,
    async (req: Request, res: Response) => {
      try {
        const requested = Array.isArray(req.body?.brands)
          ? req.body.brands.filter(isAllowedBrand)
          : [...ALLOWED_BRANDS];
        const targets: ServerSolarBrand[] =
          requested.length > 0 ? requested : [...ALLOWED_BRANDS];

        const forceApSystems = Boolean(req.body?.forceApSystems);
        const results = await Promise.all(
          targets.map((brand) =>
            syncBrandFromServer(brand, {
              force: brand === 'apsystems' ? forceApSystems : false,
            }),
          ),
        );
        const plants = results.flatMap((r) => r.plants);
        const liveBrands = results
          .filter((r) => r.configured && r.ok)
          .map((r) => r.brand);

        res.json({
          ok: true,
          syncedAt: new Date().toISOString(),
          liveBrands,
          results: results.map((r) => ({
            brand: r.brand,
            configured: r.configured,
            ok: r.ok,
            plantCount: r.plants.length,
            message: r.message,
            syncedAt: r.syncedAt,
          })),
          plants,
        });
      } catch (err) {
        console.error('[monitoramento/sync]', err);
        res.status(500).json({
          ok: false,
          error: 'Erro interno ao sincronizar os portais de monitoramento.',
        });
      }
    },
  );

  // 4. On-demand plant generation history (day / week / month / year)
  app.get(
    '/api/connectors/plant-history',
    connectorRateLimit,
    async (req: Request, res: Response) => {
      try {
        const brand = req.query.brand;
        const period = req.query.period ?? 'day';
        const externalPlantId = parseSafeIdentifier(req.query.externalPlantId);
        const serialNumber = parseSafeIdentifier(req.query.serialNumber);
        const dataloggerId = parseSafeIdentifier(req.query.dataloggerId);
        const rawDate =
          typeof req.query.date === 'string' ? req.query.date.trim() : undefined;

        if (!isAllowedBrand(brand)) {
          res.status(400).json({ ok: false, message: 'Fabricante inválido.' });
          return;
        }
        if (!isAllowedPeriod(period)) {
          res.status(400).json({
            ok: false,
            message: 'Período inválido. Use day, week, month ou year.',
          });
          return;
        }
        if (!externalPlantId) {
          res
            .status(400)
            .json({ ok: false, message: 'Identificador de usina inválido.' });
          return;
        }
        if (rawDate && !ISO_DATE_REGEX.test(rawDate)) {
          res.status(400).json({
            ok: false,
            message: 'Data inválida. Use o formato YYYY-MM-DD.',
          });
          return;
        }

        const result = await fetchPlantHistory(
          {
            brand,
            externalPlantId,
            serialNumber,
            dataloggerId,
            date: rawDate,
          },
          period,
        );
        res.json(result);
      } catch (err) {
        console.error('[monitoramento/plant-history]', err);
        res.status(500).json({
          ok: false,
          message: 'Erro interno ao consultar o histórico de geração.',
        });
      }
    },
  );

  // 5. On-demand plant architecture (APsystems microinverters/panels & string MPPT inputs)
  app.get(
    '/api/connectors/plant-architecture',
    connectorRateLimit,
    async (req: Request, res: Response) => {
      try {
        const brand = req.query.brand;
        const externalPlantId = parseSafeIdentifier(req.query.externalPlantId);
        const serialNumber = parseSafeIdentifier(req.query.serialNumber);
        const dataloggerId = parseSafeIdentifier(req.query.dataloggerId);

        if (!isAllowedBrand(brand)) {
          res.status(400).json({ ok: false, message: 'Fabricante inválido.' });
          return;
        }
        if (!externalPlantId) {
          res
            .status(400)
            .json({ ok: false, message: 'Identificador de usina inválido.' });
          return;
        }

        const result = await fetchPlantArchitecture({
          brand,
          externalPlantId,
          serialNumber,
          dataloggerId,
        });
        res.json(result);
      } catch (err) {
        console.error('[monitoramento/plant-architecture]', err);
        res.status(500).json({
          ok: false,
          message: 'Erro interno ao consultar a arquitetura da usina.',
        });
      }
    },
  );

  // 6. Extract solar utility bill PDF/image data for Economy Report
  app.post(
    '/api/monitoramento/extract-bill',
    connectorRateLimit,
    async (req: Request, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          fileName?: string;
          mimeType?: string;
          base64Data?: string;
        };
        const result = await extractUtilityBillFromFile(body);
        res.setHeader('Cache-Control', 'no-store');
        res.status(result.statusCode).json(
          result.ok
            ? { ok: true, bill: result.bill }
            : { ok: false, error: result.error },
        );
      } catch (err) {
        console.error('[monitoramento/extract-bill]', err);
        res.status(500).json({
          ok: false,
          error: 'Erro interno ao processar a conta de energia.',
        });
      }
    },
  );

  // 7. Synchronize official ANEEL B1 residential tariffs (Dados Abertos ANEEL)
  app.get(
    '/api/monitoramento/aneel-tariffs',
    connectorRateLimit,
    async (req: Request, res: Response) => {
      try {
        const force = req.query.force === '1' || req.query.force === 'true';
        const snapshot = await fetchAneelTariffsSnapshot({ force });
        res.setHeader('Cache-Control', 'no-store');
        res.json({ ok: true, snapshot });
      } catch (err) {
        console.error('[monitoramento/aneel-tariffs]', err);
        res.status(500).json({
          ok: false,
          error: 'Erro interno ao sincronizar tarifas oficiais da ANEEL.',
        });
      }
    },
  );
}
