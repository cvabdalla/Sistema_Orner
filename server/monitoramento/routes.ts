import type { Express, NextFunction, Request, Response } from 'express';
import {
  getAllConnectorStatuses,
  syncBrandFromServer,
} from './connectors.ts';
import type { ServerSolarBrand } from './connectors.ts';
import {
  fetchPlantArchitecture,
  fetchPlantHistory,
} from './plantDetails.ts';
import { extractUtilityBillFromFile } from './billExtractor.ts';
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
  // 1. Check which server-side OpenAPI connectors have Secrets configured
  app.get('/api/connectors/status', (_req: Request, res: Response) => {
    const connectors = getAllConnectorStatuses();
    const configuredCount = connectors.filter((c) => c.configured).length;
    res.json({
      ok: true,
      configuredCount,
      totalCount: connectors.length,
      connectors,
    });
  });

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
              'Fabricante inválido. Use growatt, foxess, deye, apsystems ou goodwe.',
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

        const results = await Promise.all(
          targets.map((brand) => syncBrandFromServer(brand)),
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
}
