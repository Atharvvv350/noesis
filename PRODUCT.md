# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary users are researchers, students, and lifelong learners who synthesize PDFs, readings, and study notes into structured understanding.

## Product Purpose

Noesis is an intelligent second-brain web application that combines calm, distraction-free rich-text writing with multimodal document extraction and grounded AI synthesis. It exists so learners and researchers can gather source material, write their own notes, and interrogate their notebooks without losing source traceability. Success means users can quickly turn scattered readings and notes into verified understanding backed by real citations.

## Positioning

Noesis pairs a quiet rich-text writing environment with grounded Retrieval-Augmented Generation (RAG) citations (`[source: "Note Title"]`), encrypted Bring-Your-Own-Key (BYOK) support across Google Gemini, OpenAI, and Claude, and an explicit mode toggle between **Notebook** (strictly grounded in the user's notes) and **Web & General** AI assistance.

## Operating Context

- **Authentication (`/login`)**: Email/password and Google OAuth via Supabase, including email verification and password recovery flows.
- **Notebooks Dashboard (`/dashboard`)**: Create, rename, describe, open, and delete notebooks.
- **Notebook Workspace (`/notebook/:notebookId`)**: Desktop-primary three-panel workspace with a Notes & OCR Sources sidebar (note list plus drag-and-drop PDF/image OCR upload), a central TipTap rich-text editor (auto-save, manual save, re-indexing, font selection, and inline AI actions), and an AI Copilot panel (Notebook RAG mode vs. Web & General mode with clickable note citations). Responsive mobile web support via sheet drawers.
- **Settings (`/settings`)**: Standard vs. Power (BYOK) AI mode configuration, preferred AI provider selection (`auto`, Gemini, OpenAI, Claude) with key verification, appearance and editor preferences (theme, default editor font, auto-save delay), and account management.

## Capabilities and Constraints

- **Confirmed capabilities**:
  - Rich-text editing via TipTap with auto-save, re-indexing, and inline AI actions (summarize, improve writing, fix spelling and grammar, extract action items, expand ideas).
  - Multimodal OCR & PDF extraction for `.pdf`, `.png`, `.jpg`, and `.webp` files (up to 10 MB), indexing extracted content into notebook notes.
  - Semantic vector search via Postgres `pgvector` with automatic direct database fallback.
  - Encrypted BYOK storage (AES-256-GCM) for Gemini, OpenAI, and Claude API keys alongside optional server-side fallback keys.
  - Per-user data isolation enforced with Supabase Row-Level Security (RLS) across notebooks, notes, and embeddings.
- **Technical & operational constraints**:
  - Web platform (`web`), optimized as a desktop-primary workspace with responsive mobile web support.
  - Grounded Notebook mode must cite actual user notes rather than fabricating sources.
- **Explicitly undecided facts**:
  - Usage limits, quotas, or monetization tiers for hosted Standard AI vs. pure BYOK have not yet been established.

## Brand Commitments

- **Name**: Noesis
- **Tagline**: Knowledge, understood.
- **Existing assets**: `artifacts/noted-ai/public/favicon.svg`
- **Trust & privacy commitments**: Personal BYOK API keys are encrypted at rest (AES-256-GCM) and never stored or returned in plain text; user notes and embeddings remain isolated per account via RLS.

## Evidence on Hand

- Product positioning and feature summary in `readme.md` and `artifacts/noted-ai/index.html`.
- Working monorepo implementation across `artifacts/noted-ai` (React/Vite frontend), `artifacts/api-server` (Express 5 API), and `lib/api-spec` / `lib/api-zod` / `lib/api-client-react`.
- **Absences**: No customer testimonials, case studies, usage benchmarks, pricing tiers, or press quotes exist in the repository; future work must not fabricate them.

## Product Principles

1. **Ground synthesis in real sources**: AI answers in Notebook mode must trace back to the user's actual notes and extracted documents via explicit citations.
2. **Preserve user ownership and provider choice**: Encrypted BYOK support across Gemini, OpenAI, and Claude prevents vendor lock-in and protects credentials.
3. **Keep reading, writing, and questioning together**: Source extraction (PDF/image OCR), distraction-free drafting, and AI Q&A live in one continuous workspace.
4. **Prioritize deep desktop work without excluding mobile**: Optimize multi-panel synthesis for desktop screens while maintaining responsive, accessible mobile web flows.

## Accessibility & Inclusion

Target standard **WCAG AA** accessibility across all application surfaces, including sufficient color contrast, full keyboard operability, clear focus states, and accessible labels and error feedback.
