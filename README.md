# CampusFlow

[![CI](https://github.com/Turcka/PI6semestre-CampusFlow/actions/workflows/ci.yml/badge.svg)](https://github.com/Turcka/PI6semestre-CampusFlow/actions/workflows/ci.yml)
![Node](https://img.shields.io/badge/node-%3E%3D20-339933?logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-PWA-61DAFB?logo=react&logoColor=black)
![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL-3FCF8E?logo=supabase&logoColor=white)

**Plataforma SaaS para gestão de visitas guiadas ao campus.** O CampusFlow conecta o candidato que quer conhecer a faculdade ao promotor (aluno guia) e ao professor mais adequados ao perfil dele, agenda a visita sem conflito de horários e acompanha todo o processo até a matrícula.

Projeto Integrador do 6º semestre, Instituto Mauá de Tecnologia.

---

## Sumário

- [O problema](#o-problema)
- [Como funciona](#como-funciona)
- [Funcionalidades](#funcionalidades)
- [Stack](#stack)
- [Arquitetura](#arquitetura)
- [Estrutura do repositório](#estrutura-do-repositório)
- [Como rodar](#como-rodar)
- [Testes e qualidade](#testes-e-qualidade)
- [Documentação](#documentação)
- [Roadmap](#roadmap)
- [Como contribuir](#como-contribuir)
- [Equipe](#equipe)

---

## O problema

Visitas ao campus são um dos momentos que mais influenciam a decisão de matrícula, mas costumam ser organizadas na mão: planilhas, mensagens soltas, horários que se sobrepõem e um guia escolhido sem levar em conta o que o candidato procura. O resultado é uma visita genérica, retrabalho para a secretaria e pouca informação sobre o que funcionou.

O CampusFlow resolve isso com três ideias centrais:

1. **Conhecer o candidato antes da visita**, por meio de uma conversa com um secretário virtual (LLM).
2. **Escolher a melhor dupla promotor + professor** com um algoritmo de match baseado em curso, interesses e perfil.
3. **Agendar sem conflitos**, com a garantia feita no próprio banco de dados.

## Como funciona

```mermaid
flowchart LR
  A[Candidato acessa<br/>/visita/:campus] --> B[Cadastro]
  B --> C[Conversa com o<br/>secretário virtual]
  C --> D[Perfil do candidato<br/>interesses e foco]
  D --> E{Match}
  E --> F[Promotor<br/>aluno guia]
  E --> G[Professor<br/>do curso]
  F --> H[Agendamento<br/>sem double-booking]
  G --> H
  H --> I[Confirmações<br/>e lembretes]
  I --> J[Visita e<br/>controle de presença]
  J --> K[Dashboard<br/>e conversão]
```

1. O candidato entra pelo link público do campus e faz o cadastro.
2. Um secretário virtual conduz uma conversa curta para entender o curso de interesse, o que ele busca na faculdade e suas prioridades. Se a LLM estiver desligada, o sistema usa um questionário de perguntas configuráveis.
3. As respostas viram um perfil (interesses, foco da visita e traços comportamentais).
4. O match calcula uma pontuação para cada promotor e professor disponível, com critérios obrigatórios, complementares e de desempate, e gera uma justificativa da escolha.
5. O candidato escolhe um horário livre. O banco impede que dois agendamentos ocupem o mesmo horário.
6. Promotor e professor recebem o briefing do visitante, e o candidato acompanha tudo pelo portal **Minha visita**.

## Funcionalidades

| Perfil | O que pode fazer |
| --- | --- |
| **Candidato** | Cadastro público, conversa com o secretário virtual, escolha de horário, portal **Minha visita** para acompanhar o agendamento |
| **Promotor** (aluno guia) | Onboarding com foto e questionário de perfil, disponibilidade, convocações e solicitações de visita, minhas visitas com briefing do candidato |
| **Professor** | Onboarding, disponibilidade, visitas atribuídas, perfil com dados cadastrais |
| **Admin** (secretaria) | Dashboard com indicadores, calendário geral, visitas, candidatos, pendências e controle de presença, moderação, configuração do assistente e das perguntas |

Destaques técnicos:

- **Secretário virtual com LLM**, com suporte a OpenAI, Anthropic e Gemini, limite de turnos e de tokens por sessão e remoção de dados pessoais (PII) antes do envio ao modelo.
- **Motor de match** com pesos configuráveis por critério (afinidade de curso, interesses em comum, similaridade de perfil etc.).
- **Anti double-booking** garantido no PostgreSQL com constraint `EXCLUDE` sobre intervalos de horário.
- **Multi-tenant** com Row Level Security (RLS) no Supabase.
- **Documentação da API** gerada com OpenAPI/Swagger.

## Stack

| Camada | Tecnologia |
| --- | --- |
| Frontend / PWA | React, TypeScript, Tailwind CSS, Vite, TanStack Query |
| Backend / API | Node.js, Express, TypeScript, Zod, Pino |
| Banco de dados | Supabase (PostgreSQL, Auth, Storage, filas e cron) |
| Inteligência artificial | OpenAI, Anthropic ou Gemini (configurável) |
| Mensageria | WhatsApp Cloud API, SendGrid |
| Mapa | Mapbox e Leaflet |
| Qualidade | Vitest, ESLint, Prettier, GitHub Actions |

## Arquitetura

```mermaid
flowchart LR
  subgraph web [apps/web - PWA React]
    Publico[Área pública<br/>candidato]
    Painel[Painel<br/>admin, promotor, professor]
  end
  subgraph api [apps/api - Express]
    Rotas[REST /api/v1]
    Chatbot[chatbot + LLM]
    Match[match]
    Agenda[availability + scheduling]
    Jobs[worker de filas]
  end
  subgraph supa [Supabase]
    DB[(PostgreSQL + RLS)]
    Auth[Auth]
    Storage[Storage]
  end
  subgraph ext [Externos]
    LLM[Provedor de LLM]
    Msg[WhatsApp e SendGrid]
  end
  Publico --> Rotas
  Painel --> Rotas
  Painel --> Auth
  Rotas --> Chatbot --> LLM
  Rotas --> Match --> DB
  Rotas --> Agenda --> DB
  Chatbot --> DB
  Jobs --> DB
  Jobs --> Msg
  Painel --> Storage
```

Detalhes em [`docs/arquitetura.md`](docs/arquitetura.md).

## Estrutura do repositório

```
PI6semestre-CampusFlow/
├── .github/workflows/  # CI: testes e build a cada push e pull request
├── apps/
│   ├── api/            # API REST (módulos em src/modules, integrações em src/integrations)
│   └── web/            # PWA React (telas em src/features)
├── packages/
│   └── shared/         # Tipos, enums e schemas Zod usados pela API e pelo web
├── supabase/
│   ├── migrations/     # Migrações SQL numeradas
│   └── seed.sql        # Dados iniciais
├── scripts/            # Migração, seed e utilitários do banco
└── docs/               # Arquitetura, planos por camada e sprints
```

## Como rodar

### Pré-requisitos

- Node.js 20 ou superior e npm 10 ou superior
- Um projeto Supabase (remoto) **ou** Docker + [Supabase CLI](https://supabase.com/docs/guides/cli) para rodar localmente

### Passo a passo

```bash
# 1. Clonar e instalar
git clone https://github.com/Turcka/PI6semestre-CampusFlow.git
cd PI6semestre-CampusFlow
npm install

# 2. Criar os arquivos de ambiente
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env
# Preencha as chaves do Supabase (peça as credenciais do projeto à equipe)

# 3. (Opcional) Subir o Supabase local e aplicar migrações + seed
npm run db:local:start
npm run db:reset

# 4. Criar os usuários de demonstração
npm run seed:users

# 5. Subir API + frontend
npm run dev
```

| URL | Serviço |
| --- | --- |
| http://localhost:5173 | Frontend |
| http://localhost:3333 | API |
| http://localhost:3333/docs | Documentação interativa da API (Swagger) |
| http://localhost:3333/health | Health check |

### Contas de demonstração

Depois de `npm run seed:users`, todas com a senha `CampusFlow123!`:

| Perfil | E-mail |
| --- | --- |
| Admin | `admin@campusflow.local` |
| Promotor | `promotor@campusflow.local` |
| Professor | `professor@campusflow.local` |

Perfis contrastantes para testar o match:

| Foco | Promotor | Professor |
| --- | --- | --- |
| Prática e laboratórios | `promotor.pratica@campusflow.local` | `prof.pratica@campusflow.local` |
| Teoria e pesquisa | `promotor.academico@campusflow.local` | `prof.teoria@campusflow.local` |
| Mercado e empregabilidade | `promotor.carreira@campusflow.local` | `prof.carreira@campusflow.local` |

### Secretário virtual (LLM)

Por padrão a LLM vem desligada e o sistema usa o questionário configurável. Para ligar, preencha em `apps/api/.env`:

```env
LLM_ENABLED=true
LLM_PROVIDER=openai      # openai | anthropic | gemini
LLM_API_KEY=sua-chave
LLM_MODEL=gpt-4o-mini
```

Depois, o admin ativa o assistente em **Configurações**.

### Observações de desenvolvimento

- Em desenvolvimento, o cadastro aceita qualquer CPF com 11 dígitos. Em produção a validação completa é aplicada. Para forçar o modo de teste, use `RELAX_CPF_VALIDATION=true` / `VITE_RELAX_CPF_VALIDATION=true`.
- Nunca coloque a `SUPABASE_SERVICE_ROLE_KEY` no `.env` do frontend.

### Scripts úteis

| Comando | O que faz |
| --- | --- |
| `npm run dev` | API + frontend |
| `npm run dev:full` | API + frontend + worker de filas |
| `npm run dev:api` / `npm run dev:web` | Só a API / só o frontend |
| `npm test` | Roda os testes de todos os pacotes |
| `npm run lint` | Verifica o código com ESLint |
| `npm run build` | Gera o build de produção |
| `npm run format` | Formata o código com Prettier |
| `npm run db:migrate` / `db:seed` / `db:status` | Gerencia migrações e seed |
| `npm run seed:users` | Cria os usuários de demonstração |

## Testes e qualidade

```bash
npm test
```

- **API:** testes unitários com Vitest para o match (`scoring`), geração de horários (`slot-generator`), secretário virtual (extração, prompt e remoção de PII), normalização de candidatos, analytics e templates.
- **Web:** Vitest + Testing Library, começando pelas funções de formatação (`lib/format`).
- **CI:** o GitHub Actions roda os testes e o build a cada push na `main` e em todo pull request.

## Documentação

| Documento | Conteúdo |
| --- | --- |
| [`arquitetura.md`](docs/arquitetura.md) | Visão geral, requisitos e decisões técnicas |
| [`plano-banco-de-dados.md`](docs/plano-banco-de-dados.md) | Modelagem, migrações e RLS |
| [`plano-backend.md`](docs/plano-backend.md) | Módulos e rotas da API |
| [`plano-frontend.md`](docs/plano-frontend.md) | Telas e fluxos do PWA |
| [`plano-llm-secretario-virtual.md`](docs/plano-llm-secretario-virtual.md) | Secretário virtual com LLM |
| [`sprints/`](docs/sprints/) | Roteiros das sprints 1, 2 e 3 |

## Roadmap

**Entregue**

- [x] Base do monorepo, banco multi-tenant com RLS e autenticação
- [x] Cadastro público do candidato e portal **Minha visita**
- [x] Questionário configurável e secretário virtual com LLM
- [x] Motor de match promotor + professor com justificativa
- [x] Agendamento sem double-booking, disponibilidade e convocações
- [x] Onboarding de promotores e professores
- [x] Dashboard, calendário, pendências e controle de presença
- [x] Redesign da interface
- [x] Pipeline de CI

**Próximos passos**

- [ ] Integração com Microsoft Outlook para a agenda dos professores ([sprint 2](docs/sprints/sprint-2-outlook-agenda-avancada.md))
- [ ] Tema claro/escuro e refinamentos de perfil ([sprint 3](docs/sprints/sprint-3-perfil-temas-refinamento-ui.md))
- [ ] Ampliar os testes do frontend

## Como contribuir

1. Crie uma branch a partir da `main`: `git checkout -b nome-da-melhoria`
2. Faça commits pequenos, um por mudança, com mensagens claras.
3. Rode `npm test` antes de enviar.
4. Abra um pull request. O CI precisa ficar verde antes do merge.

## Equipe

| Nome | RA |
| --- | --- |
| Arthur Trindade de Souza | 24.002046 |
| Pedro Henrique de Paiva Bittencourt | 24.001627 |
| Miguel Gonçalves Neto | 24.009270 |
