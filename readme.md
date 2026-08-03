# Noesis — Knowledge, understood.

Noesis is a next-generation full-stack monorepo for an intelligent second brain — combining serene, distraction-free writing with grounded multimodal AI. Built with a React/Vite frontend, an Express + Supabase backend, semantic vector search, and end-to-end encrypted Bring-Your-Own-Key (BYOK) support.

---

## 🌟 Key Features

- **✨ Grounded AI Copilot (RAG)**: Chat with your notes using Retrieval-Augmented Generation. Get accurate answers with inline citations (`[source: "Note Title"]`) grounded strictly in your own writing.
- **📄 Multimodal OCR & PDF Extraction**: Drag and drop PDF documents (`.pdf`) or images (`.png`, `.jpg`, `.webp`) to instantly extract text and index document content.
- **🔑 BYOK (Bring Your Own Key)**: Support for personal **Google Gemini**, **OpenAI (ChatGPT)**, and **Claude (Anthropic)** API keys. All keys are encrypted at rest using AES-256-GCM.
- **🔍 Semantic Vector Search**: Meaning-based similarity search using Postgres embeddings, backed by automatic direct database fallback so your AI never loses context.
- **✍️ Premium Leather-Bound Editor**: Rich-text editing powered by TipTap with auto-save, distraction-free typography, and custom themes.

---

## 🏗️ Monorepo Architecture

Noesis is organized using **pnpm workspaces**:

```
noesis/
├── artifacts/
│   ├── noted-ai/         # Frontend React 19 + Vite + Tailwind CSS + shadcn/ui application
│   ├── api-server/       # Backend Node.js + Express 5 server (Auth, AI BYOK, pgvector, OCR)
│   └── mockup-sandbox/   # UI component sandbox
├── lib/
│   ├── api-zod/          # Shared Zod validation schemas and TypeScript types
│   ├── api-client-react/ # Generated React Query hooks and API client
│   └── api-spec/         # OpenAPI/Swagger API specification
└── scripts/              # Build and utility scripts
```

---

## 🚀 Getting Started

### Prerequisites
- [Node.js](https://nodejs.org/) (v20+)
- [pnpm](https://pnpm.io/) (v9+)

### Installation & Run

1. **Install workspace dependencies**:
   ```bash
   pnpm install
   ```

2. **Run Frontend and Backend locally**:
   - Start Backend API server (`port 3001`):
     ```bash
     pnpm --filter @workspace/api-server run dev
     ```
   - Start Frontend Web App (`port 5173`):
     ```bash
     pnpm --filter @workspace/noted-ai run dev
     ```

3. **Verify Full Workspace Build & Types**:
   ```bash
   pnpm run typecheck
   pnpm run build
   ```

---

## 🔒 Security & Industry Standards

- **Secret Protection**: All environment variables and `.env` files are ignored in `.gitignore`.
- **API Key Encryption**: Personal API keys (Gemini, OpenAI, Claude) are never stored in plain text.
- **Strict Row-Level Security (RLS)**: Every note, embedding, and notebook query enforces user-level isolation.
- **End-to-End Type Safety**: Shared Zod schemas (`@workspace/api-zod`) guarantee frontend and backend contracts are checked at compile time.