# Guia de Integração — Módulo Novo Orçamento (Sistema Orner)

Este módulo foi construído de forma isolada dentro de `src/modules/novo-orcamento/` para ser copiado diretamente para o Sistema Orner sem acoplamento a banco de dados ou estado global externo.

## 1. Dependências necessárias no sistema principal

- `react` (18+) e `react-dom`
- `lucide-react`
- `recharts` (utilizado nos gráficos de geração mensal e fluxo de caixa de 25 anos)
- `tailwindcss` com suporte a classe `dark` (`dark:` em todos os componentes). Em Tailwind v4, garanta `@custom-variant dark (&:where(.dark, .dark *));` no CSS global.

## 2. Como plugar no Sistema Orner

```tsx
import {
  NovoOrcamentoModulo,
  type OrnerDataProvider,
  type OrnerOrcamento,
} from './modules/novo-orcamento';

export function PaginaOrcamento({ currentUser, ornerDb, existingBudget, navigate }) {
  const dataProvider: OrnerDataProvider = {
    getAll: (collection) => ornerDb.getAll(collection),
    getById: (collection, id) => ornerDb.getById(collection, id),
    save: (collection, item) => ornerDb.save(collection, item),
    update: (collection, id, partial) => ornerDb.update(collection, id, partial),
    delete: (collection, id) => ornerDb.delete(collection, id),
  };

  return (
    <NovoOrcamentoModulo
      currentUser={currentUser}
      dataProvider={dataProvider}
      initialBudget={existingBudget}
      externalFinalPrice={existingBudget?.precoVendaFinal}
      onSaved={(budget: OrnerOrcamento) => {
        console.log('Orçamento salvo:', budget.id);
      }}
      onCancel={() => navigate('/orcamentos')}
    />
  );
}
```

## 3. Coleções utilizadas via `dataProvider`

O módulo **não** acessa `localStorage` nem APIs diretamente. Todas as leituras e gravações ocorrem via `dataProvider`:

| Coleção | Operações | Finalidade no módulo |
| --- | --- | --- |
| `orcamentos` | `getAll`, `save`, `update`, `delete` | Persistência dos orçamentos fotovoltaicos |
| `lavagem_clients` | `getAll`, `save`, `update` | Seleção de clientes existentes e cadastro/atualização rápida |
| `stock_items` | `getAll`, `save` | Catálogo de módulos (`category === 'modulo'`) e inversores (`category === 'inversor'`), incluindo cadastro manual de novos modelos |
| `suppliers` | `getAll` | Exibição do fornecedor vinculado a cada item de estoque (`supplier_id`) |
| `instaladores` | `getAll` | Compatibilidade com o cadastro de instaladores do Sistema Orner |
| `system_configs` | `getAll`, `save`, `update` | Parâmetros padrão do sistema e marcas/fornecedores preferenciais |

## 4. Campos extras / opcionais recomendados nas tabelas existentes

Nenhuma tabela nova é obrigatória. Todos os campos abaixo têm fallback seguro caso ainda não existam na base atual do Sistema Orner:

### `orcamentos`
- Campos padrão já utilizados: `id`, `owner_id`, `savedAt`, `status` (`'Em Aberto' | 'Aprovado' | 'Finalizado' | 'Parado' | 'Perdido'`), `formState`, `calculated`, `custos_estimados`, `variants` (opcional).
- Campos adicionais gravados no objeto:
  - `code`: código legível da proposta (ex.: `ORC-2026-0142`)
  - `owner_name`: nome do consultor logado
  - `client_id`: vínculo opcional com o `id` de `lavagem_clients`

### `lavagem_clients`
- Campos padrão já utilizados: `id`, `name`, `phone`, `cep`, `address`, `address_number`, `complement`, `city`, `uf`, `plates_count` (atualizado com a quantidade de módulos do sistema).
- Campos opcionais salvos quando preenchidos:
  - `document` (CPF/CNPJ)
  - `email`
  - `consumer_unit` (número da UC)
  - `segment` (`'Residencial' | 'Comercial' | 'Industrial' | 'Rural'`)

### `stock_items`
- Campos utilizados para módulos (`category: 'modulo'`): `brand`, `model`, `sku`, `supplier_id`, `quantity`, `unit_cost`, `power_wp`, `efficiency`, `temp_coeff_pmax`, `degradation_annual_pct`, `area_m2`, `weight_kg`, `technology`, `warranty_product_years`, `warranty_performance_years`, `distributors`, `catalog_source`, `synced_at`.
- Campos utilizados para inversores (`category: 'inversor'`): `brand`, `model`, `sku`, `supplier_id`, `quantity`, `unit_cost`, `inverter_type` (`'String' | 'Microinversor' | 'Híbrido'`), `nominal_power_kw`, `max_dc_power_kw`, `mppt_count`, `inverter_efficiency_pct`, `voltage`, `phase` (`'monofasico' | 'trifasico'`), `warranty_years`, `distributors`, `catalog_source`, `synced_at`.
- Campos utilizados para baterias em sistemas híbridos (`category: 'bateria'`): `brand`, `model`, `sku`, `supplier_id`, `quantity`, `unit_cost`, `capacity_kwh`, `battery_voltage_v`, `battery_chemistry`, `dod_pct`, `cycles`, `warranty_years`, `distributors`, `catalog_source`.

### `system_configs`
- O módulo procura registros `{ id, key, value }` com as chaves opcionais abaixo (usando valores padrão internos se ausentes):
  - `valor_km_padrao` (número, ex.: `2.4`)
  - `pr_padrao` (número, ex.: `80`)
  - `margem_padrao` (número, ex.: `22`)
  - `imposto_padrao` (número, ex.: `6`)
  - `comissao_padrao` (número, ex.: `5`)
  - `engenharia_padrao` (número, ex.: `1450`)
  - `instalacao_por_kwp_padrao` (número, ex.: `680`)
  - `bos_por_kwp_padrao` (número, ex.: `360`)
  - `frete_padrao` (número, ex.: `350`)
  - `validade_proposta_dias` (número, ex.: `15`)
  - `empresa_nome` (texto, ex.: `'Orner Energia Solar Ltda.'`)
  - `marcas_modulos` (JSON array de marcas preferenciais de placas)
  - `marcas_inversores_string` (JSON array de marcas preferenciais de inversores string)
  - `marcas_microinversores` (JSON array de marcas preferenciais de microinversores)
  - `marcas_inversores_hibridos` (JSON array de marcas preferenciais de inversores híbridos)
  - `fornecedores_br_ativos` (JSON array de distribuidores solares no Brasil)
  - `catalogo_auto_sync` (booleano — atualiza o catálogo automaticamente ao acessar)
  - `catalogo_ultima_atualizacao` (ISO string da última sincronização)

## 5. Atualização automática de catálogo e fichas técnicas

O módulo aceita a prop opcional `catalogSyncEndpoint` (padrão `'/api/solar-catalog/sync'`). No ambiente de testes, o servidor Express (`server.ts`) fornece esse endpoint para buscar modelos e fichas técnicas atualizadas dos distribuidores no Brasil conforme as marcas selecionadas, persistindo os itens em `stock_items` via `dataProvider`.

## 6. Observação sobre a imagem de capa da proposta

O componente `ProposalPreviewView.tsx` referencia uma imagem ilustrativa em `COVER_IMAGE_PATH`. Caso não copie essa imagem para o sistema principal, o componente possui fallback visual automático em CSS/SVG sem quebrar o layout.
