# Busca — plataforma inteligente de pesquisa de empresas e contatos

O Busca encontra empresas, estabelecimentos e profissionais em várias fontes legítimas (mapas, dados públicos brasileiros, redes sociais, sites institucionais, diretórios e marketplaces). Ele reúne os dados de cada empresa num único registro, sem duplicatas, filtra pelo que você pediu e transforma o resultado em listas de prospecção exportáveis.

```
"Clínicas odontológicas em Goiânia que possuem Instagram, mas não possuem site"
   └─▶ Segmento: Clínica odontológica (CNAE 8630504 · OSM amenity=dentist · Google "dentist")
       Cidade: Goiânia - GO · Com Instagram · Sem site
```

- **Sem dependências.** Roda com Node.js ≥ 22.5 puro: servidor HTTP, SQLite nativo (`node:sqlite`) e `fetch`. Basta `npm start`, sem `npm install`.
- **37 conectores** carregados dinamicamente: 19 em JavaScript e 18 manifestos JSON declarativos.
- **29 testes automatizados**: unidade, conectores e ponta a ponta com HTTP e banco reais. As APIs externas são simuladas com respostas no formato oficial de cada uma.

## Prestadores de serviço e mensagens automáticas

- **Mais de 50 profissões reconhecidas**: costureira, eletricista, encanador, diarista, manicure, jardinagem e corte de grama, confeiteira, mecânico, fretes, técnico de celular e outras. Plural e gênero não atrapalham: "costureiras" e "costureiro" caem no mesmo segmento. Cada profissão consulta várias frases ("costureira", "ateliê de costura", "ajustes de roupas"), etiquetas do OpenStreetMap, palavras no nome dos estabelecimentos e CNAEs de MEI.
- **Aba Mensagens**: cadastre modelos com variáveis (`{saudacao}`, `{nome}`, `{servico}`, `{cidade}`, `{bairro}`, `{meu_nome}`, `{minha_empresa}`). O botão **WhatsApp** abre a conversa (app ou WhatsApp Web) com o texto já escrito; a pessoa só aperta enviar. A **fila de envio** passa por todos os resultados ou pelos itens "novos" de uma lista, um de cada vez, e marca quem já foi contatado. O Busca não dispara mensagens sozinho, o que respeita os termos do WhatsApp e evita bloqueio do número.

## Início rápido

```bash
cp .env.example .env            # defina BUSCA_SECRET (openssl rand -hex 32)
npm start                       # http://localhost:3000
npm test
```

O primeiro usuário cadastrado cria a organização e vira **admin**. Em **Fontes de dados**, cole as chaves das APIs que você contratou e clique em **Testar conexão**.

Sem nenhuma chave, já funcionam: OpenStreetMap (Overpass + Nominatim), BrasilAPI (CNPJ), ViaCEP, IBGE, Compras.gov.br, o crawler de sites e a base local da Receita, depois de importada.

Com Docker: `docker compose up -d`. O serviço `maintenance` aplica diariamente as políticas de retenção.

### Base completa do CNPJ (recomendado)

A Receita Federal publica todo mês a base de estabelecimentos, com nome fantasia, CNAE, endereço, telefones e e-mail declarados. Importá-la permite buscar por segmento, cidade, bairro e CEP em todo o Brasil, sem custo por consulta:

```bash
# baixe Estabelecimentos*.zip, Empresas*.zip, Municipios.zip e Cnaes.zip de
# https://arquivos.receitafederal.gov.br/dados/cnpj/dados_abertos_cnpj/
npm run import:receita -- --dir=./receita --uf=GO,DF      # --uf é opcional (base nacional ≈ 60 mi linhas)
```

## Publicar (Netlify + servidor da API)

O Netlify hospeda só páginas estáticas, por isso sozinho mostra "Page not found" e não executa a API. A configuração já vem pronta para separar as duas partes:

1. **API no Render** (ou Railway, Fly.io, VPS): New → Blueprint → aponte para o repositório. O `render.yaml` cria o serviço com disco persistente. Copie a URL gerada, por exemplo `https://busca-api.onrender.com`.
2. **Interface no Netlify**: no `netlify.toml` (e em `public/_redirects`), troque `SEU-BACKEND.onrender.com` pela URL do passo 1 e faça um novo deploy. O Netlify publica a pasta `public/` e repassa `/api/*` para o servidor no mesmo domínio, então o login continua funcionando.

## Arquitetura

```
                ┌──────────── Interface web (public/) ── SPA, SSE, mapa Leaflet ────────────┐
                │                                                                            │
 API REST ──▶ routes/api.js ── auth (sessão por cookie ou chave de API bsk_…) ── CSRF ── cotas
                │
                ▼
     search/parser.js ──▶ search/location.js ──▶ search/orchestrator.js
     PT-BR → consulta       CEP/bairro/cidade/UF →   ├─ consulta em paralelo todos os conectores ativos (timeout por fonte)
     estruturada            lat/lng, raio, bbox      ├─ merge.js: deduplicação (CNPJ, telefone, domínio, @, nome+distância)
     (taxonomy.js:          (ViaCEP, IBGE,           ├─ enriquecimento: CNPJ por nome na base Receita → site institucional
      sinônimos → OSM,       Google/HERE/Nominatim)  │   → Instagram Business → consulta cadastral do CNPJ
      Google, CNAE)                                  ├─ filters.js: local + filtros combinados + supressão LGPD + pontuação
                                                     └─ persistência (companies, company_sources c/ expiração por fonte)
                │
                ▼
     connectors/registry.js ── descobre builtin/*.js, manifests/*.json e DATA_DIR/connectors/** (hot reload)
     connectors/base.js     ── contrato: search · lookupCnpj · enrich · geocode · test
     connectors/declarative.js ── motor JSON: rest_json · CKAN · diretórios schema.org (JSON-LD)
     core/infra.js          ── HTTP com retry/backoff, rate limit por fonte (token bucket), cache SQLite
```

Cada empresa segue um **modelo normalizado** (`core/model.js`) e registra a **proveniência** de cada dado. O sistema sabe, por exemplo, que o telefone veio de "Google + OSM" e o e-mail do site. As URLs são classificadas automaticamente: um "site" que aponta para o Instagram vira rede social, e Linktree ou wa.me não contam como site próprio.

O WhatsApp aparece em dois níveis: **confirmado** (link wa.me no site, tag `contact:whatsapp` no OSM, bio do Instagram) e **provável** (celular em cadastro comercial). Os filtros permitem exigir só o confirmado.

## Fontes

| Categoria | Fonte | Situação |
|---|---|---|
| Mapas | Google Places API (New), Foursquare Places, HERE, TomTom, Azure Maps (sucessor do Bing Maps), Apple Maps Server API, Yelp Fusion | Funcional com a chave da API |
| Mapas | OpenStreetMap (Overpass) + Nominatim | Funcional, sem chave |
| Dados públicos | Receita Federal (base local), BrasilAPI CNPJ, CNPJ.ws, ViaCEP, IBGE | Funcional, sem chave |
| Dados públicos | Compras.gov.br (fornecedores), portais CKAN estaduais e municipais | Funcional (beta): confira os parâmetros no Swagger ou configure o `resource_id` |
| Redes sociais | Instagram Graph (Business Discovery), Facebook Pages Search, YouTube Data API | Funcional com app e token aprovados pela Meta ou Google |
| Web | Sites institucionais (crawler com robots.txt), diretórios, associações e franquias com schema.org | Funcional; os diretórios exigem as URLs de listagem |
| Marketplaces | Mercado Livre Developers | Funcional com token OAuth (a API não expõe contato do vendedor) |
| Parceiros | Casa dos Dados, Econodata, EmpresAqui, CNPJ.biz, TeleListas, Apontador, Solutudo, LinkedIn, TikTok, OLX, Shopee, Redesim, Google Business Profile | **Modelo de manifesto**: exige contrato ou autorização. Ajuste a URL e o mapeamento ao receber a documentação do parceiro |

> **Fontes legítimas.** O Busca não faz scraping de sites ou plataformas que proíbem coleta automatizada. Diretórios comerciais sem API só entram mediante acordo; para esses casos o manifesto já está pronto. O crawler visita apenas o site próprio de cada empresa e respeita o robots.txt.

Políticas de retenção por fonte: o Google permite guardar só o `place_id` (coordenadas por até 30 dias) e o Yelp, 24 h. Elas vêm declaradas em `meta.retentionDays` e são aplicadas por `npm run maintenance`.

## Adicionar uma fonte sem recompilar

**Opção 1 — manifesto JSON** (`src/connectors/manifests/` ou `DATA_DIR/connectors/manifests/`):

```json
{
  "id": "guia_regional_x", "name": "Guia Regional X", "category": "directory", "status": "stable",
  "auth": [{ "key": "GUIA_X_TOKEN", "label": "Token", "secret": true }],
  "capabilities": ["search"], "rateLimit": { "rps": 2 },
  "request": { "url": "https://api.guiax.com.br/v1/empresas", "headers": { "Authorization": "Bearer {{cred.GUIA_X_TOKEN}}" },
               "query": { "q": "{{query}}", "cidade": "{{city}}", "uf": "{{state}}", "pagina": "{{page}}" } },
  "pagination": { "type": "page", "start": 1, "maxPages": 3 },
  "response": { "items": "dados[]", "id": "id", "url": "link",
    "fields": { "name": "fantasia|razao", "cnpj": "cnpj", "phone": "telefones[]", "email": "email", "website": "site",
                "district": "bairro", "city": "cidade", "state": "uf", "instagram": "redes.instagram", "lat": "lat", "lng": "lng" } }
}
```

**Opção 2 — classe JS** (`DATA_DIR/connectors/minha-fonte.js`):

```js
import { Connector } from '../../src/connectors/base.js';
export default class MinhaFonte extends Connector {
  static meta = { id: 'minha_fonte', name: 'Minha Fonte', category: 'directory', auth: [], capabilities: ['search'], defaultEnabled: true };
  async search(q, loc, { limit }) {
    const data = await this.http.get('https://api.exemplo.com/busca', { query: { q: this.queryText(q, loc), lat: loc.lat, lng: loc.lng } });
    return data.items.map((i) => this.builder(i.id, i.url).name(i.nome).phone(i.fone).email(i.email).url(i.site).geo(i.lat, i.lng).build());
  }
}
```

Depois clique em **Recarregar conectores** na tela de fontes, ou chame `POST /api/connectors/reload`.

## API REST

Autentique com `Authorization: Bearer bsk_…` (gere a chave em **Conta**).

```bash
curl -X POST "http://localhost:3000/api/searches?wait=true" -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"q":"pet shops no Setor Bueno em Goiânia com WhatsApp","overrides":{"filters":{"has_email":true}},"enrich":true}'
```

| Método | Rota | Descrição |
|---|---|---|
| POST | `/api/parse` | Interpreta a frase, sem executar a busca |
| POST | `/api/searches` | Inicia a busca (202 + id; ou `?wait=true` para receber o resultado) |
| GET | `/api/searches/:id/events` | Progresso em tempo real (SSE): `parsed`, `location`, `source`, `merged`, `enrich`, `done` |
| GET | `/api/searches/:id` · `/export?format=csv\|json` | Resultado e exportação |
| GET/POST/PATCH/DELETE | `/api/lists…` | Listas, status do lead (novo → cliente), notas, exportação |
| POST | `/api/companies/:id/enrich` | Reenriquece uma empresa sob demanda |
| GET/PUT/POST | `/api/connectors…` | Fontes: ativar, credenciais (criptografadas), opções, teste, recarga |
| GET/POST/DELETE | `/api/suppression` | Opt-out LGPD por telefone, e-mail, CNPJ ou domínio |
| GET | `/api/usage` · `/api/audit` | Consumo por fonte no mês e trilha de auditoria |

Filtros aceitos em `overrides.filters`: `has_phone`, `has_mobile`, `has_whatsapp` (`whatsapp_confirmed_only`), `has_email`, `has_website`, `has_social`, `has_instagram`, `has_facebook`, `has_linkedin`, `has_youtube`, `has_tiktok`, `has_cnpj`, `min_rating`, `status`, `exclude_mei`. Use `true` para "com" e `false` para "sem".

## LGPD e segurança

- **Base legal.** Prospecção B2B com dados de contato empresariais costuma se apoiar no legítimo interesse (art. 7º, IX), o que exige teste de balanceamento, transparência e canal de opt-out. Telefones e e-mails de MEI e empresário individual são dados pessoais. Há o filtro "Excluir MEI" e a opção correspondente no conector da Receita. *Isto não é parecer jurídico: valide com seu DPO.*
- A **lista de supressão** é aplicada na busca, na leitura, nas listas e nas exportações.
- A **auditoria** registra pesquisas, exportações, mudanças de credenciais e opt-outs.
- **Credenciais** são guardadas com AES-256-GCM, mascaradas na interface e isoladas por organização. Senhas usam scrypt; sessões usam cookie HttpOnly com proteção CSRF.
- **CSV** sai com proteção contra injeção de fórmulas e BOM UTF-8 com `;`, para abrir corretamente no Excel em português.

## Desenvolvimento

```bash
node test/mock-server.js   # servidor com APIs externas simuladas (chave Google: test-google-key), porta 3100
npm run dev                # recarga automática
```

## Próximos passos sugeridos para escala

1. Trocar o SQLite por PostgreSQL + PostGIS (o acesso a dados está concentrado em `db/` e `services/`).
2. Mover o orquestrador para workers com fila (BullMQ ou pg-boss) e permitir buscas agendadas ou recorrentes.
3. Adicionar billing por plano (a tabela `usage` já registra chamadas por fonte e organização).
4. Incluir mais fontes: PNCP (contratos públicos), portais de transparência estaduais e juntas comerciais conveniadas.
5. Integrar CRMs (RD Station, HubSpot, Pipedrive) por webhook ao mover leads de status.
