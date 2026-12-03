# AI inference

`ai_providers`, `ai_models`, `ai_chat` and `ai_embeddings` let an agent talk to an AI model through the server: chat, the same chat streamed, and vectors for texts, with one call shape whether the model is hosted by OpenAI, Anthropic, Google, a local Ollama, or a gateway such as OpenRouter, Groq, Together, vLLM or LM Studio.

The four native APIs are spoken directly over HTTP, so no provider SDK is installed and no dependency grows with a provider. There is no image, audio, tool-calling or reranking support, and no new provider families.

## What each family supports

| Family | Chat | Streaming | Embeddings |
| --- | --- | --- | --- |
| `openai` | yes | yes, SSE (`data:` … `[DONE]`) | yes, `POST /embeddings` |
| `openai-compatible` | yes | yes, SSE | yes, `POST /embeddings` |
| `anthropic` | yes | yes, SSE (`content_block_delta`, `message_delta`) | **no** — no embeddings endpoint; `ai_embeddings` refuses with an explanation and sends nothing |
| `google` (Gemini) | yes | yes, `streamGenerateContent?alt=sse` | yes, `:batchEmbedContents` |
| `ollama` (local) | yes | yes, NDJSON on `/api/chat` | yes, `POST /api/embed` |

`ai_providers` returns exactly this matrix as `capabilities: {chat, streaming, embeddings}` per provider, plus the configured embeddings model. It never sends a request, so it is the cheap first call.

## What the tools add over `curl`

- **One shape.** The same arguments for four APIs; translation to `messages`, `contents`, `systemInstruction`, SSE or NDJSON happens on the server.
- **Keys that do not enter the conversation.** A key is read from the environment or the encrypted secret store, used in-process, and never returned, traced, put in a progress notification or echoed in an error.
- **Streaming that keeps the old contract.** `ai_chat` with `stream: true` still returns the whole reply, finish reason and usage; the chunks only add progress while it runs.
- **Honest failures.** A wrong model, a revoked key, a quota stop, a missing embeddings model or an Anthropic embeddings request is an `isError` that says what to change, never a silent fallback.
- **Usage.** Tokens as the provider reported them, plus latency, so a cost decision is made on numbers.

## Setup

Pick a provider and set the key where the agent cannot read it from a tool result. Both places work:

```sh
export AGENT_ENV_OPENAI_API_KEY="…"
export AGENT_ENV_ANTHROPIC_API_KEY="…"
export AGENT_ENV_GOOGLE_API_KEY="…"
```

```text
secret_set name="openai-api-key" value="…" description="OpenAI inference"
secret_set name="anthropic-api-key" value="…"
secret_set name="google-api-key" value="…"
```

The secret store encrypts values with AES-256-GCM at rest, and the server's single filtered exit replaces every stored value with `«redacted:name»` in results, resources, traces and API responses. Environment keys are never printed either: the AI code only puts them in a request header.

Local Ollama needs no key:

```sh
ollama serve
ollama pull llama3.2                 # chat
ollama pull nomic-embed-text         # embeddings
```

A gateway that copies OpenAI's API needs only its root:

```text
ai_chat provider="openai-compatible" base_url="https://openrouter.ai/api/v1" model="…" prompt="…"
```

Set `AGENT_ENV_AI_PROVIDER` to make `provider` optional in `ai_chat`.

## Chat

```text
ai_providers
  → which providers are ready, what each supports, no request sent

ai_models provider="anthropic"
  → [{"id":"claude-…","name":"Claude …"}]

ai_chat provider="openai" model="gpt-…" system="Be brief" prompt="What is a monad?"
  → {"provider":"openai","model":"gpt-…","text":"…","finish_reason":"stop",
     "usage":{"input":32,"output":87,"total":119},"latency_ms":1420,"chars":412,
     "streamed":false,"complete":true,"chunks":1}
```

A conversation is a `messages` array; `system` is sugar for the leading system message:

```text
ai_chat provider="google" model="gemini-…" messages=[
  {"role":"user","content":"Name three prime numbers."},
  {"role":"assistant","content":"2, 3 and 5."},
  {"role":"user","content":"And three more."}
]
```

`max_tokens` defaults to `AGENT_ENV_AI_MAX_TOKENS` (2048). `temperature` is passed through as given; a provider that rejects a value says so in its own error.

## Streaming

`stream: true` uses the provider's own stream and assembles it back into the normal result:

| Family | Request | What is parsed | Terminator |
| --- | --- | --- | --- |
| OpenAI / compatible | `/chat/completions` with `stream: true` (native OpenAI also gets `stream_options.include_usage`) | `choices[0].delta.content`, `finish_reason`, final `usage` | `data: [DONE]` |
| Anthropic | `/messages` with `stream: true` | `message_start` (input tokens), `content_block_delta` text, `message_delta` `stop_reason` and output tokens | `message_stop` / `message_delta` |
| Gemini | `:streamGenerateContent?alt=sse` | `candidates[0].content.parts[].text`, `finishReason`, `usageMetadata` | end of body (Gemini has no terminator event) |
| Ollama | `/api/chat` with `stream: true` | NDJSON `message.content` per line, `done_reason`, `prompt_eval_count`, `eval_count` | `done: true` |

While the stream runs, the server sends `notifications/progress` when the client supplied a progress token: `progress` is the chunk number and `message` is that chunk's reply text. Every delta is emitted, so a host that renders notifications shows the answer as it is generated. The prompt, the request body, the headers and the key are never part of a notification.

The final result is unchanged in shape: `text` is every delta joined, `finish_reason` and `usage` come from the stream, plus `streamed: true`, `complete` and `chunks`. A host that did not ask for progress sees the same result after a slightly longer wait.

**A stream that ends early is reported, not hidden.** If the connection closes before `[DONE]`, `message_stop` or `done: true`, the tool returns the text received so far with `complete: false` and a hint that it may be cut off; it does not claim a whole reply. Partial events at the end of the buffer are ignored. If the provider answers with an error status before any text, the call is an ordinary error.

**Cancellation.** The host's abort signal cancels the HTTP request through the same per-call context as every other long tool. The connection closes, no further chunks are read, and the call ends as `cancelled` (or the SDK rejects the caller's aborted request). The provider may already have generated and billed tokens for text it sent. A key is never part of that result or its trace.

## Embeddings

```text
ai_embeddings provider="openai" model="text-embedding-3-small" texts=["alpha", "beta"]
  → {"provider":"openai","model":"text-embedding-3-small","count":2,"dimensions":1536,
     "vectors":[[0.0123, … 8 values …],[…]],"preview":8,"truncated":true,
     "values_total":3072,"usage":{"input":5,"total":5},"latency_ms":210,
     "hint":"Each vector is cut to 8 of 1536 values. Set full=true for complete vectors (3072 numbers)."}
```

`ai_embeddings` translates the request per family:

| Family | Request | Body | Reply |
| --- | --- | --- | --- |
| OpenAI / compatible | `POST {base}/embeddings` | `{model, input: texts, encoding_format: "float"}` | `data[].embedding` sorted by `index`, `usage.prompt_tokens` |
| Gemini | `POST {base}/models/{model}:batchEmbedContents` | `requests: [{model: "models/…", content: {parts: [{text}]}}]` | `embeddings[].values` |
| Ollama | `POST {base}/api/embed` | `{model, input: texts}` | `embeddings`, `prompt_eval_count` |
| Anthropic | none | — | explicit error: Anthropic has no embeddings API; nothing is sent and no other model is used |

The model is never guessed: `ai_embeddings` takes `model`, or reads `AGENT_ENV_OPENAI_EMBEDDINGS_MODEL`, `AGENT_ENV_GOOGLE_EMBEDDINGS_MODEL`, `AGENT_ENV_OLLAMA_EMBEDDINGS_MODEL`, `AGENT_ENV_OPENAI_COMPATIBLE_EMBEDDINGS_MODEL`, then the shared `AGENT_ENV_AI_EMBEDDINGS_MODEL`. With none set it fails and names the variable, because vectors from two different models are not comparable.

**Large outputs.** A 1536-dimension vector is about 12 KB of JSON; 128 texts would be a transcript on its own. By default each vector is cut to its first `preview` values (8), `dimensions` states the real size, `values_total` the full count, `truncated` is true and the hint says what `full: true` would return. Set `full: true` only when the vectors themselves are needed. The response always verifies that the provider returned one vector per text and one dimension across all vectors; anything else is refused rather than silently mixed.

**Cost.** Embeddings are billed per input token. `usage.input` is the provider's count when it reports one (OpenAI, Ollama); Gemini currently does not return a count, so it is `null` rather than an estimate.

## Configuration

| Variable | Default | What it does |
| --- | --- | --- |
| `AGENT_ENV_AI_PROVIDER` | empty | Default provider for `ai_chat`; empty means every call must name one |
| `AGENT_ENV_AI_TIMEOUT_MS` | `120000` | One inference request or one whole stream, 5 s–10 min |
| `AGENT_ENV_AI_MAX_TOKENS` | `2048` | Default reply ceiling when `max_tokens` is not given |
| `AGENT_ENV_OPENAI_BASE_URL` | `https://api.openai.com/v1` | Root for `openai` |
| `AGENT_ENV_ANTHROPIC_BASE_URL` | `https://api.anthropic.com/v1` | Root for `anthropic` |
| `AGENT_ENV_GOOGLE_BASE_URL` | `https://generativelanguage.googleapis.com/v1beta` | Root for `google` |
| `AGENT_ENV_OLLAMA_BASE_URL` | `http://127.0.0.1:11434` | Root for `ollama` |
| `AGENT_ENV_ANTHROPIC_VERSION` | `2023-06-01` | `anthropic-version` header |
| `AGENT_ENV_OPENAI_API_KEY` | empty | OpenAI key (then `OPENAI_API_KEY`, then secret `openai-api-key`) |
| `AGENT_ENV_ANTHROPIC_API_KEY` | empty | Anthropic key (then `ANTHROPIC_API_KEY`, then secret `anthropic-api-key`) |
| `AGENT_ENV_GOOGLE_API_KEY` | empty | Gemini key (then `GEMINI_API_KEY`/`GOOGLE_API_KEY`, then secret `google-api-key`) |
| `AGENT_ENV_OPENAI_COMPATIBLE_API_KEY` | empty | Optional gateway key (then secret `openai-compatible-api-key`) |
| `AGENT_ENV_AI_EMBEDDINGS_MODEL` | empty | Global embeddings model fallback |
| `AGENT_ENV_OPENAI_EMBEDDINGS_MODEL` | empty | Embeddings model for `openai` |
| `AGENT_ENV_GOOGLE_EMBEDDINGS_MODEL` | empty | Embeddings model for `google` |
| `AGENT_ENV_OLLAMA_EMBEDDINGS_MODEL` | empty | Embeddings model for `ollama` |
| `AGENT_ENV_OPENAI_COMPATIBLE_EMBEDDINGS_MODEL` | empty | Embeddings model for a gateway |

The key lookup order is always environment first, secret store second. An empty variable counts as unset, so `AGENT_ENV_OPENAI_API_KEY=""` deliberately lets the secret store answer.

## Errors

| What happened | What comes back |
| --- | --- |
| No key | `isError`, names `AGENT_ENV_…_API_KEY` and `secret_set` with the secret name; no request is sent |
| No provider and no default | `isError`, points at `ai_providers` |
| Neither `prompt` nor `messages` | `isError`; no request is sent |
| `ai_embeddings provider="anthropic"` | `isError`, says Anthropic has no embeddings API and lists the families that do; no request is sent |
| No embeddings model | `isError`, names the provider variable and the global fallback; no request is sent |
| 401 / 403 | the provider's message plus where to put a key |
| 404 | the provider's message plus "check the model id (`ai_models`) and the base URL" |
| 429 | the provider's message plus "rate limiting or out of quota" |
| Timeout or connection refused | the URL failure; for Ollama usually "is `ollama serve` running?" |
| Stream cut before its terminator | success with partial `text`, `complete: false` and a hint |
| Host cancelled | `{cancelled: true, hint}`; tokens may already be counted remotely |

No error contains a key: the header is built at the last moment and never part of a message, a trace or a progress note.

## Limits

- One request per call; a conversation sends its whole history each time, because these APIs are stateless.
- Text only: message content is a string, embeddings input is text. Images, audio, tool calling and structured-output flags are not exposed.
- Streamed replies arrive whole in the final result; the host can watch progress but the server does not expose an MCP token-level streaming API.
- `ai_models` returns ids, not prices or context windows; those come from the provider's documentation. It may not list embeddings models.
- Every chat or embeddings call spends the user's quota. `ai_providers` is free.

## What is tested

`npm test` runs every shape against a local stand-in and inspects the wire:

- **Streaming:** OpenAI SSE assembled to `Hello world` with `[DONE]`, finish reason and usage; Anthropic `message_start`/`content_block_delta`/`message_delta` joined with `end_turn` and token totals; Gemini `streamGenerateContent?alt=sse` with `usageMetadata`; Ollama NDJSON with `done: true`; `stream_options.include_usage` sent to native OpenAI; progress notifications containing sizes but not the prompt; cancelling mid-stream closing the connection with no key in the error; a stream cut before `[DONE]` returning partial text with `complete: false`.
- **Embeddings:** one vector per text with dimensions and usage (OpenAI), `batchEmbedContents` with `models/` prefixed requests (Gemini), `/api/embed` with `prompt_eval_count` (Ollama), preview truncation with `truncated`/`values_total`, Anthropic refused with no request, a missing model failing before any request, and the secret-store fallback with the key absent from the result.
- **Capabilities:** `ai_providers` reports chat/streaming/embeddings truthfully and shows the configured embeddings model.

No paid API is called by the test suite, and no real provider account is required. Use `ai_providers` with real keys to check a live setup.
