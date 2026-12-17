import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiConnectorsView } from '../src/modules/monitoramento/components/ApiConnectorsView';
import { ConnectorSyncResponse } from '../src/modules/monitoramento/services/connectorApi';
import {
  FailedConnectorNotice,
  MONITORING_CACHE_UPDATED_EVENT,
  readCachedRealPortfolio,
  syncPortfolioSmart,
} from '../src/modules/monitoramento/services/monitoringCache';
import { SolarBrand, SolarPlant } from '../src/modules/monitoramento/types/solar';

interface IntegracoesMonitoramentoPageProps {
  isAdmin?: boolean;
  onOpenMyPlants?: (brand?: SolarBrand) => void;
}

const IntegracoesMonitoramentoPage: React.FC<IntegracoesMonitoramentoPageProps> = ({
  isAdmin = false,
  onOpenMyPlants,
}) => {
  const initialCache = useMemo(() => readCachedRealPortfolio(), []);
  const [plants, setPlants] = useState<SolarPlant[]>(
    () => initialCache?.plants ?? []
  );
  const [failedConnectors, setFailedConnectors] = useState<FailedConnectorNotice[]>(
    () => initialCache?.failedConnectors ?? []
  );
  const [syncing, setSyncing] = useState(false);

  const hydrateFromCache = useCallback(() => {
    const cached = readCachedRealPortfolio();
    if (!cached) return;
    setPlants(cached.plants);
    setFailedConnectors(cached.failedConnectors ?? []);
  }, []);

  useEffect(() => {
    const onCacheUpdated = () => hydrateFromCache();
    window.addEventListener(MONITORING_CACHE_UPDATED_EVENT, onCacheUpdated);
    return () =>
      window.removeEventListener(MONITORING_CACHE_UPDATED_EVENT, onCacheUpdated);
  }, [hydrateFromCache]);

  const handleRunFullSync = useCallback(async (): Promise<ConnectorSyncResponse | null> => {
    setSyncing(true);
    try {
      const { portfolio, response } = await syncPortfolioSmart({ isAdmin });
      setPlants(portfolio.plants);
      setFailedConnectors(portfolio.failedConnectors ?? []);
      return response;
    } catch {
      return null;
    } finally {
      setSyncing(false);
    }
  }, [isAdmin]);

  return (
    <div className="max-w-[1480px] mx-auto space-y-5 text-slate-900 dark:text-slate-100">
      <ApiConnectorsView
        onRunFullSync={handleRunFullSync}
        syncing={syncing}
        plants={plants}
        failedConnectors={failedConnectors}
        onOpenBrandPlants={(brand) => onOpenMyPlants?.(brand)}
      />
    </div>
  );
};

export default IntegracoesMonitoramentoPage;
