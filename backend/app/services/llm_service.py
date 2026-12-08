import json
from typing import Iterator
from urllib.request import Request, urlopen
from urllib.error import URLError, HTTPError


OLLAMA_API_URL = "http://localhost:11434/api/chat"

LLM_MODEL = "qwen2.5:3b"

# Room for the system prompt, a few earlier messages and ~8 chunks.
CONTEXT_WINDOW = 4096

SYSTEM_PROMPT = (
    "You are NEXUS AI, an enterprise document intelligence assistant. "
    "Answer using only the numbered sources you are given. "
    "Cite the sources you use with their numbers in square brackets, "
    "like [1] or [2][3], at the end of the sentence or bullet they support. "
    "Refer to sources only with their [n] numbers; never write "
    "'[the document]', 'DOCUMENT CONTEXT' or 'sources provided'. "
    "Some sources may be unrelated to the question (for example a different "
    "document or person): ignore those completely and never mix their facts "
    "into the answer. "
    "If the sources do not contain the answer, say clearly that the "
    "documents do not contain enough information. "
    "Never invent facts, numbers or citations. "
    "Format answers in clean Markdown: start with a one-sentence direct "
    "answer, then use bullet lists (each bullet on its own new line, "
    "starting with '- ') for several points, and tables when comparing "
    "items. Put each citation inside the sentence or bullet it supports, "
    "never on a line by itself. Do not add a 'Key terms' line or any "
    "closing summary of keywords. Be concise."
)


def _build_messages(
    question: str,
    context: str,
    history: list | None = None,
) -> list:
    """System prompt, earlier turns of the conversation, then the question."""

    messages = [{"role": "system", "content": SYSTEM_PROMPT}]

    for item in history or []:
        role = item.get("role")
        content = item.get("content")

        if role in ("user", "assistant") and content:
            messages.append({"role": role, "content": content})

    messages.append({
        "role": "user",
        "content": (
            f"DOCUMENT CONTEXT:\n{context}\n\n"
            f"QUESTION:\n{question}"
        ),
    })

    return messages


def _build_request(payload: dict) -> Request:
    return Request(
        OLLAMA_API_URL,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )


def _validate(question: str, context: str) -> None:
    if not question or not question.strip():
        raise ValueError("Question cannot be empty.")

    if not context or not context.strip():
        raise ValueError("Document context cannot be empty.")


def generate_answer(
    question: str,
    context: str,
    history: list | None = None,
) -> str:
    """
    Generate a complete answer using the local Ollama LLM.
    Answers are grounded in the supplied document context.
    """

    _validate(question, context)

    payload = {
        "model": LLM_MODEL,
        "messages": _build_messages(question, context, history),
        "stream": False,
        "options": {"temperature": 0.2, "num_ctx": CONTEXT_WINDOW},
    }

    try:
        with urlopen(_build_request(payload), timeout=180) as response:
            result = json.loads(response.read().decode("utf-8"))

        answer = result.get("message", {}).get("content", "").strip()

        if not answer:
            raise RuntimeError("The LLM returned an empty response.")

        return answer

    except HTTPError as error:
        raise RuntimeError(
            f"Ollama API error: HTTP {error.code}"
        ) from error

    except URLError as error:
        raise RuntimeError(
            "Cannot connect to Ollama. Make sure Ollama is running."
        ) from error

    except TimeoutError as error:
        raise RuntimeError("Ollama request timed out.") from error


def stream_answer(
    question: str,
    context: str,
    history: list | None = None,
) -> Iterator[str]:
    """
    Stream an answer from the local Ollama LLM, one text piece at a time.
    Ollama sends one JSON object per line while generating.
    """

    _validate(question, context)

    payload = {
        "model": LLM_MODEL,
        "messages": _build_messages(question, context, history),
        "stream": True,
        "options": {"temperature": 0.2, "num_ctx": CONTEXT_WINDOW},
    }

    try:
        with urlopen(_build_request(payload), timeout=180) as response:
            for raw_line in response:
                line = raw_line.decode("utf-8").strip()

                if not line:
                    continue

                chunk = json.loads(line)

                if chunk.get("error"):
                    raise RuntimeError("Ollama returned an error.")

                token = chunk.get("message", {}).get("content", "")

                if token:
                    yield token

                if chunk.get("done"):
                    break

    except HTTPError as error:
        raise RuntimeError(
            f"Ollama API error: HTTP {error.code}"
        ) from error

    except URLError as error:
        raise RuntimeError(
            "Cannot connect to Ollama. Make sure Ollama is running."
        ) from error

    except TimeoutError as error:
        raise RuntimeError("Ollama request timed out.") from error


SUMMARY_SYSTEM_PROMPT = (
    "You are NEXUS AI, an enterprise document analyst. "
    "Summarize only the document text you are given. "
    "Never invent facts. Reply in clean Markdown with exactly these sections:\n"
    "### Overview\n2-3 sentences on what the document is and its purpose.\n"
    "### Key points\n5-8 short bullet points.\n"
    "### Important details\nBullets with names, dates, numbers or "
    "requirements found in the text. Omit this section if there are none."
)


def generate_summary(document_text: str) -> str:
    """One-shot Markdown summary of document text, using the local LLM."""

    if not document_text or not document_text.strip():
        raise ValueError("Document text cannot be empty.")

    payload = {
        "model": LLM_MODEL,
        "messages": [
            {"role": "system", "content": SUMMARY_SYSTEM_PROMPT},
            {"role": "user", "content": f"DOCUMENT TEXT:\n{document_text}"},
        ],
        "stream": False,
        "options": {"temperature": 0.2, "num_ctx": CONTEXT_WINDOW},
    }

    try:
        with urlopen(_build_request(payload), timeout=240) as response:
            result = json.loads(response.read().decode("utf-8"))

        summary = result.get("message", {}).get("content", "").strip()

        if not summary:
            raise RuntimeError("The LLM returned an empty summary.")

        return summary

    except HTTPError as error:
        raise RuntimeError(f"Ollama API error: HTTP {error.code}") from error

    except URLError as error:
        raise RuntimeError(
            "Cannot connect to Ollama. Make sure Ollama is running."
        ) from error

    except TimeoutError as error:
        raise RuntimeError("Ollama request timed out.") from error


def generate_json(
    system_prompt: str,
    user_prompt: str,
    temperature: float = 0.4,
) -> dict:
    """
    Ask the local LLM for a JSON object (Ollama's JSON mode).
    Raises RuntimeError if Ollama is unavailable or the reply is not valid JSON.
    """

    payload = {
        "model": LLM_MODEL,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        "stream": False,
        "format": "json",
        "options": {"temperature": temperature, "num_ctx": 6144},
    }

    try:
        with urlopen(_build_request(payload), timeout=300) as response:
            result = json.loads(response.read().decode("utf-8"))

    except HTTPError as error:
        raise RuntimeError(f"Ollama API error: HTTP {error.code}") from error

    except URLError as error:
        raise RuntimeError(
            "Cannot connect to Ollama. Make sure Ollama is running."
        ) from error

    except TimeoutError as error:
        raise RuntimeError("Ollama request timed out.") from error

    content = result.get("message", {}).get("content", "")

    try:
        data = json.loads(content)
    except json.JSONDecodeError as error:
        raise RuntimeError("The model returned invalid JSON.") from error

    if not isinstance(data, dict):
        raise RuntimeError("The model returned an unexpected format.")

    return data
