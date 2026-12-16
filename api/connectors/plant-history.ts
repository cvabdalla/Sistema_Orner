import { fetchPlantHistory } from '../../server/monitoramento/plantDetails.ts';
import {
  ISO_DATE_REGEX,
  checkConnectorRateLimit,
  getClientIpFromHeaders,
  getFirstQueryValue,
  isAllowedBrand,
  isAllowedPeriod,
  parseSafeIdentifier,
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
    res.status(405).json({ ok: false, message: 'Método não permitido.' });
    return;
  }

  if (!checkConnectorRateLimit(getClientIpFromHeaders(req))) {
    res.status(429).json({
      ok: false,
      message:
        'Limite de requisições atingido. Aguarde 1 minuto antes de tentar novamente.',
    });
    return;
  }

  try {
    const brand = getFirstQueryValue(req.query?.brand);
    const period = getFirstQueryValue(req.query?.period) ?? 'day';
    const externalPlantId = parseSafeIdentifier(req.query?.externalPlantId);
    const serialNumber = parseSafeIdentifier(req.query?.serialNumber);
    const dataloggerId = parseSafeIdentifier(req.query?.dataloggerId);
    const rawDate = getFirstQueryValue(req.query?.date)?.trim();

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
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(result);
  } catch (err) {
    console.error('[vercel/monitoramento/plant-history]', err);
    res.status(500).json({
      ok: false,
      message: 'Erro interno ao consultar o histórico de geração.',
    });
  }
}
