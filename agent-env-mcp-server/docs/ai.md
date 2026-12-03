# AI inference

`ai_providers`, `ai_models` and `ai_chat` let an agent ask an AI model through the server, with the same call shape whether the model is hosted by OpenAI, Anthropic, Google, a local Ollama, or a gateway such as OpenRouter, Groq, Together, vLLM or LM Studio.

This is inference only: one request in, one reply out. No streaming, no tool calling, no embeddings, no image input. The four native APIs are spoken directly over HTTP, so no provider SDK is installed and no dependency grows with a provider.

## What it is for

An agent that already has `sandbox_exec` and `curl` can call any API. These tools add what that path lacks:

- **One shape.** The same `ai_chat` arguments for four APIs; the translation to `messages`, `contents`, `systemInstruction` or Ollama's `/api/chat` happens on the server.
- **Keys that do not enter the conversation.** A key is read from the environment or the encrypted secret store, used in-process, and never returned, traced or echoed in an error.
- **Honest failures.** A wrong model, a revoked key, a quota stop or a missing key comes back as `isError` with the provider's own message and what to change.
- **Usage.** Input, output and total tokens as the provider reported them, plus latency, so a cost decision is made on numbers.

## Setup

Pick one row and set the key where the agent cannot read it from a tool result. Both places work:

```sh
# environment (read at call time, so a new shell or host restart is enough)
export AGENT_ENV_OPENAI_API_KEY="…"
export AGENT_ENV_ANTHROPIC_API_KEY="…"
export AGENT_ENV_GOOGLE_API_KEY="…"
```

```text
secret_set name="openai-api-key" value="…" description="OpenAI inference"
secret_set name="anthropic-api-key" value="…"
secret_set name="google-api-key" value="…"
```

The secret store encrypts values with AES-256-GCM at rest, and the server's single filtered exit replaces every stored value with `«redacted:name»` in results, resources, traces and API responses. An environment key is not in that store, so it is never printed by the server either — the AI code only puts it in a request header.

Local Ollama needs no key:

```sh
ollama serve            # default http://127.0.0.1:11434
ollama pull llama3.2    # then ai_models {provider:"ollama"} shows it
```

A gateway that copies OpenAI's API needs only its root:

```text
ai_chat provider="openai-compatible" base_url="https://openrouter.ai/api/v1" model="…" prompt="…"
```

Set `AGENT_ENV_AI_PROVIDER` to `openai`, `anthropic`, `google`, `ollama` or `openai-compatible` to make `provider` optional in `ai_chat`.

## The three calls

```text
ai_providers
  → which providers are ready, where each key comes from, no request sent

ai_models provider="anthropic"
  → [{"id":"claude-…","name":"Claude …"}]

ai_chat provider="openai" model="gpt-…" system="Be brief" prompt="What is a monad?"
  → {"provider":"openai","model":"gpt-…","text":"…","finish_reason":"stop",
     "usage":{"input":32,"output":87,"total":119},"latency_ms":1420,"chars":412}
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

## Endpoints and translation

| Provider | Request | System prompt | Reply text | Usage |
| --- | --- | --- | --- | --- |
| OpenAI / compatible | `POST {base}/chat/completions` | a `system` message | `choices[0].message.content` | `prompt_tokens`, `completion_tokens`, `total_tokens` |
| Anthropic | `POST {base}/messages` with `x-api-key` and `anthropic-version` | top-level `system` | `content[]` blocks of type `text` | `input_tokens`, `output_tokens` |
| Google Gemini | `POST {base}/models/{model}:generateContent` with `x-goog-api-key` | `systemInstruction.parts` | `candidates[0].content.parts[].text` | `promptTokenCount`, `candidatesTokenCount`, `totalTokenCount` |
| Ollama | `POST {base}/api/chat`, `stream: false` | passed as a `system` message | `message.content` | `prompt_eval_count`, `eval_count` |

Anthropic's version header defaults to `2023-06-01`; `AGENT_ENV_ANTHROPIC_VERSION` pins another one. Gemini model ids may be written with or without the `models/` prefix; the server adds it.

## Configuration

| Variable | Default | What it does |
| --- | --- | --- |
| `AGENT_ENV_AI_PROVIDER` | empty | Default provider for `ai_chat`; empty means every call must name one |
| `AGENT_ENV_AI_TIMEOUT_MS` | `120000` | One inference request, 5 s–10 min. A generation can legitimately take a minute |
| `AGENT_ENV_AI_MAX_TOKENS` | `2048` | Default reply ceiling when `max_tokens` is not given |
| `AGENT_ENV_OPENAI_BASE_URL` | `https://api.openai.com/v1` | Root for `openai` |
| `AGENT_ENV_ANTHROPIC_BASE_URL` | `https://api.anthropic.com/v1` | Root for `anthropic` |
| `AGENT_ENV_GOOGLE_BASE_URL` | `https://generativelanguage.googleapis.com/v1beta` | Root for `google` |
| `AGENT_ENV_OLLAMA_BASE_URL` | `http://127.0.0.1:11434` | Root for `ollama` |
| `AGENT_ENV_ANTHROPIC_VERSION` | `2023-06-01` | `anthropic-version` header |
| `AGENT_ENV_OPENAI_API_KEY` | empty | OpenAI key (falls back to `OPENAI_API_KEY`, then secret `openai-api-key`) |
| `AGENT_ENV_ANTHROPIC_API_KEY` | empty | Anthropic key (then `ANTHROPIC_API_KEY`, then secret `anthropic-api-key`) |
| `AGENT_ENV_GOOGLE_API_KEY` | empty | Gemini key (then `GEMINI_API_KEY`/`GOOGLE_API_KEY`, then secret `google-api-key`) |
| `AGENT_ENV_OPENAI_COMPATIBLE_API_KEY` | empty | Optional gateway key (then secret `openai-compatible-api-key`) |

The key lookup order is always environment first, secret store second. An empty variable counts as unset, so `AGENT_ENV_OPENAI_API_KEY=""` deliberately lets the secret store answer.

## Errors

| What happened | What comes back |
| --- | --- |
| No key | `isError`, names `AGENT_ENV_…_API_KEY` and `secret_set` with the secret name; no request is sent |
| No provider and no default | `isError`, points at `ai_providers` |
| Neither `prompt` nor `messages` | `isError`; no request is sent |
| 401 / 403 | the provider's message plus where to put a key |
| 404 | the provider's message plus "check the model id (`ai_models`) and the base URL" |
| 429 | the provider's message plus "rate limiting or out of quota" |
| Timeout or connection refused | the URL failure; for Ollama usually "is `ollama serve` running?" |
| Host cancelled the call | `{cancelled: true, hint}`; tokens may already be counted remotely |

No error contains a key: the header is built at the last moment and never part of a message.

## Limits

- One request per call; a conversation sends its whole history each time, because these APIs are stateless.
- Text only: message content is a string. Images, audio, tool calling and structured-output flags are not exposed.
- Streaming is not used; the reply arrives when the provider finishes, within `AGENT_ENV_AI_TIMEOUT_MS`. The host still sees progress heartbeats for a slow call.
- `ai_models` returns ids, not prices or context windows; those come from the provider's documentation.
- Every call spends the user's quota. `ai_providers` is free and is the right first call.

## What is tested

`npm test` runs every provider against a local stand-in that implements the four APIs, and inspects the request: the OpenAI bearer header and system message, Anthropic's `x-api-key` and version header, Gemini's key header and `systemInstruction`, Ollama's `stream: false`, the gateway without a key. It also covers `ai_models` for three shapes, Gemini's `generateContent` filter, the missing-key failure before any request, a provider 404 with the model hint, and the secret-store fallback with the key absent from the result.

No paid API is called by the test suite, and no real provider account is required. Use `ai_providers` with real keys to check a live setup.
