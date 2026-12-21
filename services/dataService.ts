
import { supabase } from '../supabaseClient';

interface IDataService {
    getAll<T>(collection: string, userId?: string, isAdmin?: boolean): Promise<T[]>;
    getPartial<T>(collection: string, fields: string, userId?: string, isAdmin?: boolean): Promise<T[]>;
    getById<T>(collection: string, id: string | number): Promise<T | null>;
    save<T extends { id: string | number }>(collection: string, item: T): Promise<T>;
    saveAll<T extends { id: string | number }>(collection: string, items: T[]): Promise<T[]>;
    update<T extends { id: string | number }>(collection: string, id: string | number, partial: Partial<T>): Promise<boolean>;
    delete(collection: string, id: string | number): Promise<boolean>;
}

class SupabaseDataService implements IDataService {
    
    private getLocal<T>(collection: string): T[] {
        if (typeof window === 'undefined' || typeof localStorage === 'undefined') return [];
        try {
            const data = localStorage.getItem(`orner_cache_${collection}`);
            return data ? JSON.parse(data) : [];
        } catch (e) {
            console.error(`Erro ao ler cache de ${collection}:`, e);
            return [];
        }
    }

    /**
     * Remove strings base64 pesadas (imagens/pdfs) de um objeto para economizar espaço no LocalStorage.
     */
    private lightenData(data: any): any {
        if (Array.isArray(data)) {
            const lightArray = data.map(item => this.lightenData(item));
            return lightArray.length > 50 ? lightArray.slice(0, 50) : lightArray;
        }
        if (data !== null && typeof data === 'object') {
            const newObj: any = {};
            for (const key in data) {
                const val = data[key];
                if (typeof val === 'string' && (val.startsWith('data:') || val.length > 3000)) {
                    newObj[key] = null; 
                } else if (typeof val === 'object') {
                    newObj[key] = this.lightenData(val);
                } else {
                    newObj[key] = val;
                }
            }
            return newObj;
        }
        return data;
    }

    private setLocal<T>(collection: string, data: T[]): void {
        if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
        const cacheKey = `orner_cache_${collection}`;
        try {
            localStorage.setItem(cacheKey, JSON.stringify(data));
        } catch (e: any) {
            if (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22) {
                console.warn(`[CACHE] Limite atingido em ${collection}. Executando limpeza de emergência...`);
                
                Object.keys(localStorage).forEach(key => {
                    if (key.startsWith('orner_cache_') && key !== cacheKey) {
                        localStorage.removeItem(key);
                    }
                });

                try {
                    localStorage.setItem(cacheKey, JSON.stringify(data));
                } catch (retryError) {
                    try {
                        const lightVersion = this.lightenData(data);
                        localStorage.setItem(cacheKey, JSON.stringify(lightVersion));
                    } catch (finalError) {
                        localStorage.removeItem(cacheKey);
                    }
                }
            } else {
                console.error(`Erro ao salvar cache de ${collection}:`, e);
            }
        }
    }
    private serialize<T>(collection: string, item: any): any {
        if (collection === 'instaladores' && item) {
            const packedEndereco = [
                item.endereco || '',
                item.numero || '',
                item.bairro || ''
            ].join(' ||| ');

            return {
                ...item,
                endereco: packedEndereco,
                numero: item.numero || '',
                bairro: item.bairro || ''
            };
        }
        if (collection === 'homologacao_entries' && item) {
            return {
                ...item,
                owner_id: (typeof item.owner_id === 'string' && item.owner_id.trim()) 
                    ? item.owner_id.trim() 
                    : null,
                responsible_user_id: (typeof item.responsible_user_id === 'string' && item.responsible_user_id.trim()) 
                    ? item.responsible_user_id.trim() 
                    : null,
                checkinId: (typeof item.checkinId === 'string' && item.checkinId.trim()) 
                    ? item.checkinId.trim() 
                    : null,
                observations: (typeof item.observations === 'string' && item.observations.trim()) 
                    ? item.observations.trim() 
                    : null
            };
        }
        if (collection === 'manutencoes' && item) {
            const logisticsMeta = {
                deslocamento: item.deslocamento !== undefined ? Number(item.deslocamento) : 0,
                pedagio: item.pedagio !== undefined ? Number(item.pedagio) : 0,
                instaladorId: item.instaladorId || '',
                distanciaObraKM: item.distanciaObraKM || '',
                quantidadeDiasViagem: item.quantidadeDiasViagem !== undefined ? Number(item.quantidadeDiasViagem) : 1,
                considerarIdaVolta: item.considerarIdaVolta !== false,
                deslocamentoValorKm: item.deslocamentoValorKm || '',
                deslocamentoHotel: item.deslocamentoHotel || '',
                deslocamentoMargem: item.deslocamentoMargem || '',
            };

            const userNotes = (item.notes || '').replace(/<!--ORNER_LOGISTICS_META:[\s\S]*?-->/g, '').trim();
            const packedNotes = userNotes 
                ? `${userNotes}\n<!--ORNER_LOGISTICS_META:${JSON.stringify(logisticsMeta)}-->`
                : `<!--ORNER_LOGISTICS_META:${JSON.stringify(logisticsMeta)}-->`;

            return {
                ...item,
                deslocamento: Number(item.deslocamento || 0),
                pedagio: Number(item.pedagio || 0),
                notes: packedNotes,
            };
        }
        if (collection === 'financial_transactions' && item) {
            const cleanDate = (val: any, fallbackToToday: boolean = false): string | null => {
                if (!val) return fallbackToToday ? new Date().toISOString().split('T')[0] : null;
                const str = String(val).trim();
                if (str.length < 8) return fallbackToToday ? new Date().toISOString().split('T')[0] : null;
                if (str.includes('T')) return str.split('T')[0];
                if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
                if (/^\d{2}\/\d{2}\/\d{4}$/.test(str)) {
                    const [d, m, y] = str.split('/');
                    return `${y}-${m}-${d}`;
                }
                const parsed = new Date(str);
                if (!isNaN(parsed.getTime())) {
                    return parsed.toISOString().split('T')[0];
                }
                return fallbackToToday ? new Date().toISOString().split('T')[0] : null;
            };

            const cleanId = (val: any): string | null => {
                if (val === undefined || val === null) return null;
                const str = String(val).trim();
                return str.length > 0 ? str : null;
            };

            const defaultOwner = '1767988420092'; // Carlos Abdalla (admin válido)
            const ownerId = cleanId(item.owner_id) || defaultOwner;

            return {
                ...item,
                owner_id: ownerId,
                amount: Number(item.amount || 0),
                type: item.type || 'despesa',
                status: item.status || 'pendente',
                dueDate: cleanDate(item.dueDate, true)!,
                launchDate: cleanDate(item.launchDate, true)!,
                paymentDate: item.status === 'pago' 
                    ? (cleanDate(item.paymentDate) || cleanDate(item.dueDate, true)!) 
                    : null,
                bankId: cleanId(item.bankId),
                categoryId: cleanId(item.categoryId),
                relatedReportId: cleanId(item.relatedReportId),
                cancelReason: cleanId(item.cancelReason),
                invoiceSent: Boolean(item.invoiceSent)
            };
        }
        return item;
    }

    private deserialize<T>(collection: string, item: any): T {
        if (collection === 'instaladores' && item) {
            // If the item already has native non-empty column values, use them!
            if (item.bairro || item.numero) {
                const parts = (item.endereco || '').split(' ||| ');
                const cleanEndereco = parts.length > 0 ? parts[0] : item.endereco;
                return {
                    ...item,
                    endereco: cleanEndereco || '',
                    numero: item.numero || '',
                    bairro: item.bairro || ''
                } as any;
            }

            const parts = (item.endereco || '').split(' ||| ');
            if (parts.length === 3) {
                return {
                    ...item,
                    endereco: parts[0],
                    numero: parts[1],
                    bairro: parts[2]
                } as any;
            } else {
                // Backward compatibility for old format ("Rua, Numero - Bairro")
                const enderecoVal = item.endereco || '';
                const hIndex = enderecoVal.indexOf(' - ');
                let streetAndNumber = enderecoVal;
                let bairro = '';
                if (hIndex > -1) {
                    streetAndNumber = enderecoVal.substring(0, hIndex);
                    bairro = enderecoVal.substring(hIndex + 3);
                }
                const cIndex = streetAndNumber.indexOf(', ');
                let street = streetAndNumber;
                let numero = '';
                if (cIndex > -1) {
                    street = streetAndNumber.substring(0, cIndex);
                    numero = streetAndNumber.substring(cIndex + 2);
                }
                return {
                    ...item,
                    endereco: street,
                    numero: numero,
                    bairro: bairro
                } as any;
            }
        }
        if (collection === 'manutencoes' && item) {
            let deslocamento = item.deslocamento;
            let pedagio = item.pedagio;
            let instaladorId = item.instaladorId;
            let distanciaObraKM = item.distanciaObraKM;
            let quantidadeDiasViagem = item.quantidadeDiasViagem;
            let considerarIdaVolta = item.considerarIdaVolta;
            let deslocamentoValorKm = item.deslocamentoValorKm;
            let deslocamentoHotel = item.deslocamentoHotel;
            let deslocamentoMargem = item.deslocamentoMargem;

            let cleanNotes = item.notes || '';
            if (typeof cleanNotes === 'string' && cleanNotes.includes('<!--ORNER_LOGISTICS_META:')) {
                const match = cleanNotes.match(/<!--ORNER_LOGISTICS_META:([\s\S]*?)-->/);
                if (match && match[1]) {
                    try {
                        const meta = JSON.parse(match[1]);
                        if (deslocamento === undefined || deslocamento === null || Number(deslocamento) === 0) {
                            if (meta.deslocamento !== undefined) deslocamento = meta.deslocamento;
                        }
                        if (pedagio === undefined || pedagio === null || Number(pedagio) === 0) {
                            if (meta.pedagio !== undefined) pedagio = meta.pedagio;
                        }
                        if (!instaladorId && meta.instaladorId) instaladorId = meta.instaladorId;
                        if (!distanciaObraKM && meta.distanciaObraKM) distanciaObraKM = meta.distanciaObraKM;
                        if (quantidadeDiasViagem === undefined && meta.quantidadeDiasViagem !== undefined) quantidadeDiasViagem = meta.quantidadeDiasViagem;
                        if (considerarIdaVolta === undefined && meta.considerarIdaVolta !== undefined) considerarIdaVolta = meta.considerarIdaVolta;
                        if (!deslocamentoValorKm && meta.deslocamentoValorKm) deslocamentoValorKm = meta.deslocamentoValorKm;
                        if (!deslocamentoHotel && meta.deslocamentoHotel) deslocamentoHotel = meta.deslocamentoHotel;
                        if (!deslocamentoMargem && meta.deslocamentoMargem) deslocamentoMargem = meta.deslocamentoMargem;
                    } catch (e) {
                        console.error("Erro ao ler metadata de logística em manutencoes:", e);
                    }
                }
                cleanNotes = cleanNotes.replace(/<!--ORNER_LOGISTICS_META:[\s\S]*?-->/g, '').trim();
            }

            return {
                ...item,
                notes: cleanNotes,
                deslocamento: Number(deslocamento || 0),
                pedagio: Number(pedagio || 0),
                instaladorId: instaladorId || '',
                distanciaObraKM: distanciaObraKM || '',
                quantidadeDiasViagem: quantidadeDiasViagem !== undefined ? Number(quantidadeDiasViagem) : 1,
                considerarIdaVolta: considerarIdaVolta !== undefined ? considerarIdaVolta !== false : true,
                deslocamentoValorKm: deslocamentoValorKm || '',
                deslocamentoHotel: deslocamentoHotel || '',
                deslocamentoMargem: deslocamentoMargem || '',
            } as any;
        }
        if (collection === 'financial_transactions' && item) {
            return {
                ...item,
                amount: Number(item.amount || 0),
                dueDate: item.dueDate ? String(item.dueDate).split('T')[0] : '',
                launchDate: item.launchDate ? String(item.launchDate).split('T')[0] : '',
                paymentDate: item.paymentDate ? String(item.paymentDate).split('T')[0] : undefined,
                bankId: item.bankId || '',
                categoryId: item.categoryId || '',
                cancelReason: item.cancelReason || undefined,
                relatedReportId: item.relatedReportId || undefined,
                invoiceSent: Boolean(item.invoiceSent)
            } as any;
        }
        if (collection === 'orcamentos' && item) {
            const fs = item.formState || {};
            return {
                ...item,
                pular_lavagem: item.pular_lavagem !== undefined ? item.pular_lavagem : Boolean(fs.pular_lavagem || fs.naoCadastrarLavagem),
                clienteExistenteId: item.clienteExistenteId || fs.clienteExistenteId || undefined,
                tipo_aprovacao: item.tipo_aprovacao || fs.tipo_aprovacao || (fs.naoCadastrarLavagem ? 'sem_cliente' : undefined),
            } as any;
        }
        if (collection === 'system_users' && item) {
            return this.mergeUserWhatsapp(item) as any;
        }
        return item;
    }

    private getUserWhatsappMap(): Record<string, string> {
        try {
            const raw = localStorage.getItem('orner_user_whatsapp_map');
            return raw ? JSON.parse(raw) : {};
        } catch {
            return {};
        }
    }

    private saveUserWhatsappMap(user: { id?: string | number; email?: string; whatsapp?: string }) {
        try {
            const map = this.getUserWhatsappMap();
            const idKey = user.id !== undefined && user.id !== null ? String(user.id) : '';
            const emailKey = (user.email || '').trim().toLowerCase();
            const value = (user.whatsapp || '').trim();
            if (value) {
                if (idKey) map[idKey] = value;
                if (emailKey) map[emailKey] = value;
            } else {
                if (idKey) delete map[idKey];
                if (emailKey) delete map[emailKey];
            }
            localStorage.setItem('orner_user_whatsapp_map', JSON.stringify(map));
        } catch {
            // ignore storage errors
        }
    }

    public mergeUserWhatsapp<T extends { id?: string | number; email?: string; whatsapp?: string }>(user: T): T {
        if (!user) return user;
        const nativeWhatsapp = (user.whatsapp || '').trim();
        if (nativeWhatsapp) {
            return { ...user, whatsapp: nativeWhatsapp };
        }
        const map = this.getUserWhatsappMap();
        const idKey = user.id !== undefined && user.id !== null ? String(user.id) : '';
        const emailKey = (user.email || '').trim().toLowerCase();
        const saved = (idKey && map[idKey]) || (emailKey && map[emailKey]) || '';
        return saved ? { ...user, whatsapp: saved } : user;
    }

    async getById<T>(collection: string, id: string | number): Promise<T | null> {
        try {
            const { data, error } = await supabase
                .from(collection)
                .select('*')
                .eq('id', id)
                .single();
            
            if (error) throw error;
            return this.deserialize<T>(collection, data);
        } catch (e: any) {
            const isNetworkError = e.message?.includes('fetch') || e.message?.includes('Failed to fetch') || e.message?.includes('network');
            if (isNetworkError) {
                console.warn(`[OFFLINE WARNING] Conexão indisponível para buscar ${collection}:${id}.`);
            } else {
                console.error(`[DB ERROR] Erro ao buscar ${collection}:${id}:`, e.message);
            }
            // Tenta no cache se falhar
            const local = this.getLocal<any>(collection);
            return local.find(i => String(i.id) === String(id)) || null;
        }
    }

    async getPartial<T>(collection: string, fields: string, userId?: string, isAdmin?: boolean): Promise<T[]> {
        try {
            let query = supabase.from(collection).select(fields);
            
            const privateCollections = [
                'orcamentos', 
                'expense_reports', 
                'purchase_requests', 
                'sales_summary',
                'lavagem_clients',
                'lavagem_packages',
                'lavagem_records',
                'checklist_checkin',
                'checklist_checkout',
                'checklist_manutencao',
                'suppliers',
                'homologacao_entries',
                'login_access_logs',
                'instaladores',
                'manutencoes',
                'historical_revenue'
            ];

            if (!isAdmin && userId && privateCollections.includes(collection)) {
                if (collection === 'homologacao_entries') {
                    query = query.or(`owner_id.eq.${userId},responsible_user_id.eq.${userId}`);
                } else {
                    query = query.eq('owner_id', userId);
                }
            }

            if (collection === 'financial_transactions') {
                query = query.order('dueDate', { ascending: false }).limit(5000);
            }

            const { data, error } = await query;
            if (error) throw error;

            const deserialized = ((data as any[]) || []).map(item => this.deserialize<T>(collection, item));
            if (data && data.length > 0) {
                try {
                    const existing = this.getLocal<any>(collection);
                    if (existing.length === 0) {
                        this.setLocal(collection, deserialized);
                    } else {
                        const map = new Map(existing.map((item: any) => [String(item.id), item]));
                        deserialized.forEach((partItem: any) => {
                            const cur = map.get(String(partItem.id));
                            map.set(String(partItem.id), cur ? { ...cur, ...partItem } : partItem);
                        });
                        this.setLocal(collection, Array.from(map.values()));
                    }
                } catch (cacheErr) {}
            }
            return deserialized;
        } catch (e: any) {
            const isNetworkError = e.message?.includes('fetch') || e.message?.includes('Failed to fetch') || e.message?.includes('network');
            const isMissingTable = e.message?.includes('Could not find the table') || e.message?.includes('does not exist') || e.message?.includes('schema cache') || e.code === '42P01';
            if (isNetworkError) {
                console.warn(`[OFFLINE WARNING] Conexão parcial indisponível ao carregar ${collection}. Usando cache local.`);
            } else if (isMissingTable) {
                console.warn(`[DB INFO] Tabela parcial '${collection}' ainda não criada no Supabase ou cache de esquema pendente.`);
            } else {
                console.error(`[DB ERROR] Erro parcial carregar ${collection}:`, e.message);
            }
            return this.getLocal<T>(collection);
        }
    }

    async getAll<T>(collection: string, userId?: string, isAdmin?: boolean): Promise<T[]> {
        try {
            const privateCollections = [
                'orcamentos', 
                'expense_reports', 
                'purchase_requests', 
                'sales_summary',
                'lavagem_clients',
                'lavagem_packages',
                'lavagem_records',
                'checklist_checkin',
                'checklist_checkout',
                'checklist_manutencao',
                'suppliers',
                'homologacao_entries',
                'login_access_logs',
                'instaladores',
                'manutencoes',
                'historical_revenue'
            ];

            // Evita baixar anexos base64 pesados em listagens em massa de expense_reports (causa statement timeout no Supabase)
            const EXPENSE_REPORT_LIGHT_FIELDS =
                'id, owner_id, requester, sector, period, periodStart, periodEnd, items, kmValueUsed, status, createdAt, totalValue, cancelReason, isInstallmentWash';

            let selectFields = collection === 'expense_reports' ? EXPENSE_REPORT_LIGHT_FIELDS : '*';
            let allRows: any[] = [];
            let pageSize = collection === 'expense_reports' ? 200 : 1000;
            let from = 0;
            let hasMore = true;

            while (hasMore) {
                let query = supabase.from(collection).select(selectFields);
                
                // Se for admin, não filtra. Se não for admin e tiver userId em coleção privada, filtra.
                if (!isAdmin && userId && privateCollections.includes(collection)) {
                    if (collection === 'homologacao_entries') {
                        query = query.or(`owner_id.eq.${userId},responsible_user_id.eq.${userId}`);
                    } else {
                        query = query.eq('owner_id', userId);
                    }
                }

                if (collection === 'financial_transactions') {
                    query = query.order('dueDate', { ascending: false });
                }

                query = query.range(from, from + pageSize - 1);

                const { data, error } = await query;
                
                if (error) {
                    const isTimeout =
                        error.code === '57014' ||
                        error.message?.toLowerCase().includes('statement timeout') ||
                        error.message?.toLowerCase().includes('canceling statement');
                    const isMissingColumn =
                        error.code === '42703' ||
                        (selectFields !== '*' && error.message?.toLowerCase().includes('column'));

                    // Se alguma coluna opcional não existir no esquema antigo, volta para '*' em lotes pequenos
                    if (isMissingColumn && selectFields !== '*') {
                        selectFields = '*';
                        pageSize = Math.min(pageSize, 25);
                        continue;
                    }

                    // Se ocorrer statement timeout, reduz o tamanho da página progressivamente e tenta novamente
                    if (isTimeout && pageSize > 5) {
                        pageSize = pageSize >= 200 ? 50 : pageSize >= 50 ? 15 : 5;
                        continue;
                    }

                    if (from === 0) {
                        const isNetworkError = error.message?.includes('fetch') || error.message?.includes('Failed to fetch') || error.message?.includes('network');
                        const isMissingTable = error.message?.includes('Could not find the table') || error.message?.includes('does not exist') || error.message?.includes('schema cache') || error.code === '42P01';
                        
                        if (isNetworkError) {
                            console.warn(`[OFFLINE WARNING] Conexão indisponível ao carregar ${collection}. Usando cache local.`);
                        } else if (isMissingTable) {
                            console.warn(`[DB INFO] Tabela '${collection}' ainda não criada no Supabase ou cache de esquema pendente. Execute o script 'supabase_update.sql' para criá-la. Detalhes:`, error.message);
                        } else if (isTimeout) {
                            console.warn(`[DB TIMEOUT] Tempo limite excedido ao carregar ${collection}. Usando cache local.`);
                        } else {
                            console.error(`[DB ERROR] Erro ao carregar ${collection}:`, error.message, error.details);
                        }
                        if (error.code === 'PGRST116') {
                            return [];
                        }
                        if (!isNetworkError && (error.message.includes('JWT') || error.code === '401' || error.message.includes('key'))) {
                            console.error(`[CRITICAL] Problema de autenticação com o Supabase detectado ao carregar ${collection}.`);
                        }
                        return this.getLocal<T>(collection);
                    }
                    break;
                }

                if (data && data.length > 0) {
                    allRows.push(...data);
                    if (data.length < pageSize) {
                        hasMore = false;
                    } else {
                        from += pageSize;
                        if (from >= 10000) hasMore = false;
                    }
                } else {
                    hasMore = false;
                }
            }

            const deserialized = allRows.map(item => this.deserialize<T>(collection, item));

            if (allRows.length > 0) {
                this.setLocal(collection, deserialized);
            }
            
            return deserialized;

        } catch (e: any) {
            const isNetworkError = e.message?.includes('fetch') || e.message?.includes('Failed to fetch') || e.message?.includes('network');
            const isMissingTable = e.message?.includes('Could not find the table') || e.message?.includes('does not exist') || e.message?.includes('schema cache') || e.code === '42P01';
            if (isNetworkError) {
                console.warn(`[OFFLINE WARNING] Erro inesperado ao carregar ${collection}:`, e.message);
            } else if (isMissingTable) {
                console.warn(`[DB INFO] Erro inesperado: Tabela '${collection}' não encontrada ou ainda não criada. Detalhes:`, e.message);
            } else {
                console.error(`[RUNTIME ERROR] Erro inesperado ao carregar ${collection}:`, e.message);
            }
            return this.getLocal<T>(collection);
        }
    }

    async save<T extends { id: string | number }>(collection: string, item: T): Promise<T> {
        if (collection === 'system_users') {
            this.saveUserWhatsappMap(item as any);
        }
        const deserializedItem = this.deserialize<T>(collection, item);
        const localData = this.getLocal<T>(collection);
        const index = localData.findIndex(i => String(i.id) === String(item.id));
        if (index > -1) {
            localData[index] = { ...localData[index], ...deserializedItem };
        } else {
            localData.push(deserializedItem);
        }
        this.setLocal(collection, localData);

        try {
            const dbItem = this.serialize(collection, item);
            const cleanItem = Object.fromEntries(
                Object.entries(dbItem).filter(([_, v]) => v !== undefined)
            );

            let resultData: any = null;
            if (collection === 'financial_transactions') {
                let currentItem = cleanItem;
                let lastError: any = null;
                for (let attempt = 0; attempt < 4; attempt++) {
                    const { data, error } = await supabase
                        .from(collection)
                        .upsert(currentItem)
                        .select()
                        .single();

                    if (!error) {
                        return this.deserialize<T>(collection, data);
                    }

                    lastError = error;
                    console.warn(`[FINANCEIRO] Tentativa ${attempt + 1} de salvar transação:`, error.message);

                    if (error.code === '23503') {
                        if (error.message?.includes('owner_id')) {
                            currentItem = { ...currentItem, owner_id: '1767988420092' };
                        }
                        if (error.message?.includes('categoryId')) {
                            currentItem = { ...currentItem, categoryId: null };
                        }
                        if (error.message?.includes('bankId')) {
                            currentItem = { ...currentItem, bankId: null };
                        }
                    } else {
                        break;
                    }
                }
                console.warn("[FINANCEIRO] Persistência direta no Supabase teve aviso. Mantendo integridade no cache local.", lastError?.message);
                return deserializedItem;
            } else if (collection === 'homologacao_entries' || collection === 'checklist_checkin' || collection === 'checklist_checkout') {
                const { error } = await supabase
                    .from(collection)
                    .upsert(cleanItem);

                if (error) {
                    if (collection === 'homologacao_entries' && (error.message?.includes('foreign key') || error.message?.includes('violates') || error.code === '23503')) {
                        console.warn("[HOMOLOGACAO] Erro de Foreign Key detectado no save. Re-tentando salvar com fallback seguro...");
                        const safeItem = {
                            ...cleanItem,
                            owner_id: '1767988420092', // Carlos Abdalla (admin válido)
                            responsible_user_id: null
                        };
                        const retry = await supabase.from(collection).upsert(safeItem);
                        if (!retry.error) {
                            return this.deserialize<T>(collection, safeItem);
                        }
                    }
                    throw error;
                }
                resultData = cleanItem;
            } else {
                const { data, error } = await supabase
                    .from(collection)
                    .upsert(cleanItem)
                    .select()
                    .single();

                if (error) {
                    if (collection === 'manutencoes' && (error.message?.includes('column') || error.message?.includes('schema cache') || error.code === '42703' || error.message?.includes('deslocamento') || error.message?.includes('pedagio'))) {
                        console.warn("[MANUTENCOES] Colunas de deslocamento não encontradas no Supabase. Salvando com compatibilidade retroativa...");
                        const {
                            deslocamento, pedagio, instaladorId, distanciaObraKM,
                            quantidadeDiasViagem, considerarIdaVolta, deslocamentoValorKm,
                            deslocamentoHotel, deslocamentoMargem, totalToCharge,
                            ...safeFallbackItem
                        } = cleanItem;
                        const retry = await supabase.from(collection).upsert(safeFallbackItem).select().single();
                        if (!retry.error) {
                            return this.deserialize<T>(collection, { ...cleanItem, ...retry.data });
                        }
                    }
                    if (collection === 'orcamentos' && (error.message?.includes('column') || error.message?.includes('schema cache') || error.code === '42703' || error.message?.includes('pular_lavagem') || error.message?.includes('clienteExistenteId') || error.message?.includes('tipo_aprovacao'))) {
                        console.warn("[ORCAMENTOS] Colunas adicionais não encontradas no Supabase. Salvando no formState (JSON) com compatibilidade retroativa...");
                        const {
                            pular_lavagem, clienteExistenteId, tipo_aprovacao,
                            ...safeFallbackItem
                        } = cleanItem;
                        const retry = await supabase.from(collection).upsert(safeFallbackItem).select().single();
                        if (!retry.error) {
                            return this.deserialize<T>(collection, { ...cleanItem, ...retry.data });
                        }
                    }
                    if (collection === 'system_users' && (error.message?.includes('whatsapp') || error.message?.includes('column') || error.message?.includes('schema cache') || error.code === '42703')) {
                        console.warn("[SYSTEM_USERS] Coluna whatsapp não encontrada no Supabase. Salvando demais campos no banco e mantendo WhatsApp localmente...");
                        const { whatsapp, ...safeFallbackItem } = cleanItem;
                        const retry = await supabase.from(collection).upsert(safeFallbackItem).select().single();
                        if (!retry.error) {
                            return this.deserialize<T>(collection, { ...retry.data, whatsapp });
                        }
                    }
                    throw error;
                }
                resultData = data;
            }

            return this.deserialize<T>(collection, resultData);
        } catch (e: any) {
            const isFetchError = e.message?.includes('fetch') || e.message?.includes('network') || e.name === 'TypeError' || e.message?.includes('Failed to fetch') || e.message?.includes('network error');
            const isMissingTable = e.message?.includes('Could not find the table') || e.message?.includes('does not exist') || e.message?.includes('schema cache') || e.code === '42P01';
            const isTrueOffline = isFetchError && (typeof window !== 'undefined' && window.navigator && window.navigator.onLine === false);
            
            const isDbSchemaOrRlsError = 
                e.message?.includes('policy') || 
                e.message?.includes('security') || 
                e.message?.includes('does not exist') || 
                e.message?.includes('column') || 
                e.message?.includes('coluna') || 
                e.message?.includes('não existe') || 
                e.message?.includes('relação') || 
                e.message?.includes('violates') || 
                e.message?.includes('viola') || 
                e.message?.includes('constraint') || 
                e.message?.includes('null') || 
                e.code === '42P01' || 
                e.code === '42703' || 
                e.code === '23502' || 
                e.code === '23505';
            
            if (isTrueOffline || collection === 'login_access_logs' || isFetchError || isMissingTable) {
                console.warn(`[DATABASE SAVE FALLBACK] ${collection}: Salvo com sucesso no cache local. Detalhe:`, e.message);
                return deserializedItem;
            } else if (isDbSchemaOrRlsError) {
                console.error(`[DATABASE SCHEMA/SECURITY ERROR] ${collection}:`, e.message);
                throw new Error(`Erro de Banco de Dados / RLS: ${e.message || 'Acesso negado ou tabela incorreta'}`);
            } else {
                console.error(`[SAVE ERROR] ${collection}:`, e.message);
                throw e;
            }
        }
    }

    async saveAll<T extends { id: string | number }>(collection: string, items: T[]): Promise<T[]> {
        const deserializedItems = items.map(item => this.deserialize<T>(collection, item));
        const localData = this.getLocal<T>(collection);
        deserializedItems.forEach(item => {
            const index = localData.findIndex(i => String(i.id) === String(item.id));
            if (index > -1) localData[index] = { ...localData[index], ...item };
            else localData.push(item);
        });
        this.setLocal(collection, localData);

        try {
            const dbItems = items.map(item => this.serialize(collection, item));
            const cleanItems = dbItems.map(item => 
                Object.fromEntries(Object.entries(item).filter(([_, v]) => v !== undefined))
            );

            if (collection === 'financial_transactions') {
                const { data, error } = await supabase
                    .from(collection)
                    .upsert(cleanItems)
                    .select();

                if (!error) {
                    return ((data as any[]) || []).map(item => this.deserialize<T>(collection, item));
                }

                console.warn("[FINANCEIRO BATCH] Lote com aviso no Supabase, salvando com recuperação individual:", error.message);
                const results: T[] = [];
                for (const item of items) {
                    try {
                        const saved = await this.save<T>(collection, item);
                        results.push(saved);
                    } catch (err) {
                        results.push(this.deserialize<T>(collection, item));
                    }
                }
                return results;
            }

            const { data, error } = await supabase
                .from(collection)
                .upsert(cleanItems)
                .select();

            if (error) throw error;
            return ((data as any[]) || []).map(item => this.deserialize<T>(collection, item));
        } catch (e: any) {
            const isFetchError = e.message?.includes('fetch') || e.message?.includes('network') || e.name === 'TypeError' || e.message?.includes('Failed to fetch') || e.message?.includes('network error');
            const isTrueOffline = isFetchError && (typeof window !== 'undefined' && window.navigator && window.navigator.onLine === false);
            if (isTrueOffline || collection === 'login_access_logs' || isFetchError) {
                console.warn(`[OFFLINE BATCH SAVE STATE] ${collection}: Salvo localmente. Motivo:`, e.message);
                return deserializedItems;
            } else {
                console.error(`[BATCH SAVE ERROR] ${collection}:`, e.message);
                throw e;
            }
        }
    }

    async update<T extends { id: string | number }>(collection: string, id: string | number, partial: Partial<T>): Promise<boolean> {
        // 1. Atualiza cache local imediatamente
        const localData = this.getLocal<any>(collection);
        const index = localData.findIndex(i => String(i.id) === String(id));
        if (index > -1) {
            localData[index] = { ...localData[index], ...partial };
            this.setLocal(collection, localData);
        }

        // 2. Realiza o update pontual no Supabase sem re-enviar dados pesados (ex: arquivos base64)
        try {
            const cleanPartial = Object.fromEntries(
                Object.entries(partial).filter(([_, v]) => v !== undefined)
            );

            const { error } = await supabase
                .from(collection)
                .update(cleanPartial)
                .eq('id', id);

            if (error) {
                console.error(`[DB ERROR] Erro no update pontual de ${collection}:${id}:`, error);
                throw error;
            }
            return true;
        } catch (e: any) {
            const isFetchError = e.message?.includes('fetch') || e.message?.includes('network') || e.name === 'TypeError' || e.message?.includes('Failed to fetch');
            if (isFetchError) {
                console.warn(`[OFFLINE WARNING] Conexão indisponível ao atualizar ${collection}:${id}. Salvo no cache.`);
                return true;
            }
            throw e;
        }
    }

    async delete(collection: string, id: string | number): Promise<boolean> {
        const localData = this.getLocal<any>(collection);
        const filtered = localData.filter(i => String(i.id) !== String(id));
        this.setLocal(collection, filtered);

        try {
            const { error } = await supabase
                .from(collection)
                .delete()
                .eq('id', id);

            if (error) throw error;
            return true;
        } catch (e: any) {
            const isFetchError = e.message?.includes('fetch') || e.message?.includes('network') || e.name === 'TypeError' || e.message?.includes('Failed to fetch') || e.message?.includes('network error');
            const isTrueOffline = isFetchError && (typeof window !== 'undefined' && window.navigator && window.navigator.onLine === false);
            if (isTrueOffline) {
                console.warn(`[OFFLINE DELETE STATE] ${collection}: Removido localmente (offline). Motivo:`, e.message);
                return true;
            } else if (isFetchError) {
                console.error(`[DATABASE DELETE ERROR] ${collection}: Erro de rede mesmo online:`, e.message);
                throw new Error(`Erro de rede ao tentar excluir registro: ${e.message || 'Falha no servidor'}`);
            } else {
                console.error(`[DELETE ERROR] ${collection}:`, e.message);
                throw e;
            }
        }
    }
}

export const dataService = new SupabaseDataService();
