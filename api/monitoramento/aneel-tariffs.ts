import { fetchAneelTariffsSnapshot } from '../../server/monitoramento/aneelTariffs.ts';
import {
  checkConnectorRateLimit,
  getClientIpFromHeaders,
} from '../../server/monitoramento/validation.ts';
import type {
  VercelRequestLike,
  VercelResponseLike,
} from '../../server/monitoramento/validation.ts';

export default async function handler(
  req: VercelRequestLike,
  res: VercelResponseLike,
): Promise<void> {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.status(405).json({ ok: false, error: 'Método não permitido.' });
    return;
  }

  if (!checkConnectorRateLimit(getClientIpFromHeaders(req))) {
    res.status(429).json({
      ok: false,
      error: 'Limite de consultas atingido. Aguarde 1 minuto.',
    });
    return;
  }

  try {
    const force = req.query?.force === '1' || req.query?.force === 'true';
    const snapshot = await fetchAneelTariffsSnapshot({ force });
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ ok: true, snapshot });
  } catch (err) {
    console.error('[vercel/monitoramento/aneel-tariffs]', err);
    res.status(500).json({
      ok: false,
      error: 'Erro interno ao sincronizar tarifas oficiais da ANEEL.',
    });
  }
}
