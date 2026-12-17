import { syncBrandFromServer } from '../../../server/monitoramento/connectors.ts';
import {
  checkConnectorRateLimit,
  getClientIpFromHeaders,
  getFirstQueryValue,
  isAllowedBrand,
} from '../../../server/monitoramento/validation.ts';
import type {
  VercelRequestLike,
  VercelResponseLike,
} from '../../../server/monitoramento/validation.ts';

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
    const brandParam = getFirstQueryValue(req.query?.brand);
    if (!isAllowedBrand(brandParam)) {
      res.status(400).json({
        ok: false,
        error:
          'Fabricante inválido. Use growatt, foxess, deye, apsystems, intelbras ou goodwe.',
      });
      return;
    }

    const result = await syncBrandFromServer(brandParam);
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      ok: result.ok,
      brand: result.brand,
      configured: result.configured,
      plantCount: result.plants.length,
      syncedAt: result.syncedAt,
      message: result.message,
    });
  } catch (err) {
    console.error('[vercel/monitoramento/test]', err);
    res.status(500).json({
      ok: false,
      error: 'Erro interno ao testar o conector do fabricante.',
    });
  }
}
