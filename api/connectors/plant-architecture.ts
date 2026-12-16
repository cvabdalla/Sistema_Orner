import { fetchPlantArchitecture } from '../../server/monitoramento/plantDetails.ts';
import {
  checkConnectorRateLimit,
  getClientIpFromHeaders,
  getFirstQueryValue,
  isAllowedBrand,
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
    const externalPlantId = parseSafeIdentifier(req.query?.externalPlantId);
    const serialNumber = parseSafeIdentifier(req.query?.serialNumber);
    const dataloggerId = parseSafeIdentifier(req.query?.dataloggerId);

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
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(result);
  } catch (err) {
    console.error('[vercel/monitoramento/plant-architecture]', err);
    res.status(500).json({
      ok: false,
      message: 'Erro interno ao consultar a arquitetura da usina.',
    });
  }
}
