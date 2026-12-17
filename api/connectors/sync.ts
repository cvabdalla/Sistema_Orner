import { syncBrandFromServer } from '../../server/monitoramento/connectors.ts';
import type { ServerSolarBrand } from '../../server/monitoramento/connectors.ts';
import {
  ALLOWED_BRANDS,
  checkConnectorRateLimit,
  getClientIpFromHeaders,
  isAllowedBrand,
  parseJsonBody,
} from '../../server/monitoramento/validation.ts';
import type {
  VercelRequestLike,
  VercelResponseLike,
} from '../../server/monitoramento/validation.ts';

export default async function handler(
  req: VercelRequestLike,
  res: VercelResponseLike,
): Promise<void> {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ ok: false, error: 'Método não permitido.' });
    return;
  }

  if (!checkConnectorRateLimit(getClientIpFromHeaders(req))) {
    res.status(429).json({
      ok: false,
      error:
        'Limite de requisições de sincronização atingido. Aguarde 1 minuto antes de tentar novamente.',
    });
    return;
  }

  try {
    const body = parseJsonBody(req.body);
    const requested = Array.isArray(body.brands)
      ? body.brands.filter(isAllowedBrand)
      : [...ALLOWED_BRANDS];
    const targets: ServerSolarBrand[] =
      requested.length > 0 ? requested : [...ALLOWED_BRANDS];

    const forceApSystems = Boolean(body.forceApSystems);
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

    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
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
    console.error('[vercel/monitoramento/sync]', err);
    res.status(500).json({
      ok: false,
      error: 'Erro interno ao sincronizar os portais de monitoramento.',
    });
  }
}
