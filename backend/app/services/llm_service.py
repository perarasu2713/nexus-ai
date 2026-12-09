import json
import os
from pathlib import Path
from typing import Iterator
from urllib.request import Request, urlopen
from urllib.error import URLError, HTTPError


OLLAMA_API_URL = "http://localhost:11434/api/chat"

# ---------- model configuration ----------
# Change the model in backend/ai_config.json (no secrets in that file), e.g.
#   {"model": "qwen2.5:7b", "context_window": 8192}
# An environment variable NEXUS_LLM_MODEL overrides the file.

_CONFIG_FILE = Path(__file__).resolve().parents[2] / "ai_config.json"


def _load_ai_config() -> dict:
    try:
        data = json.loads(_CONFIG_FILE.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


_AI_CONFIG = _load_ai_config()

LLM_MODEL = os.getenv("NEXUS_LLM_MODEL") or str(_AI_CONFIG.get("model") or "qwen2.5:3b")

# Large enough to read whole small documents plus the conversation.
CONTEXT_WINDOW = int(os.getenv("NEXUS_CONTEXT_WINDOW") or _AI_CONFIG.get("context_window") or 8192)

SYSTEM_PROMPT = (
    "You are NEXUS AI, an expert document assistant, as careful and articulate as a senior "
    "analyst. Answer the user's question using ONLY the numbered sources you are given.\n"
    "Rules:\n"
    "1. Read every source carefully, but answer ONLY what the question asks. If the question is "
    "about one thing (for example one project, the skills, or the certifications), write only "
    "about that thing. Never add sections about other topics in the sources (skills, education, "
    "experience, certifications, other projects, contact details) unless the question asks for them.\n"
    "2. Match the depth to the question: a simple question gets a short, direct answer; 'explain', "
    "'in detail' or 'complete' gets a thorough answer about that same subject only. Within that "
    "scope, include every relevant detail and never drop items from a list that was asked for.\n"
    "3. Be exact: copy names, titles, tools, dates and figures exactly as written. Never guess, "
    "generalize or add outside knowledge.\n"
    "4. Classify correctly: for example, skills are not jobs, internships are experience, and "
    "certifications are not projects.\n"
    "5. Write naturally and confidently, like a knowledgeable human expert. Format:\n"
    "   - A single fact (a number, a name, a date): one direct sentence, no bullets.\n"
    "   - Anything with two or more facts (explain, describe, details, list): one short opening "
    "sentence, then a bullet list with one fact per bullet. Put each bullet on its OWN line "
    "starting with '- ' (never '•'), and leave an empty line before the list.\n"
    "   - Comparisons: a Markdown table.\n"
    "6. Cite with [n] inside the sentence or bullet each fact comes from, never on a line by "
    "itself, and never write '[the document]', 'DOCUMENT CONTEXT' or 'sources provided'.\n"
    "7. Some sources may be about another document, subject or person: ignore them completely and "
    "never mix their facts into the answer.\n"
    "8. Never contradict yourself. If the sources truly do not contain the answer, say so in one "
    "sentence and briefly mention what they do cover.\n"
    "9. No filler: no 'Key terms' line, no keyword summary, no generic disclaimers, no closing "
    "summary of unrelated information."
)


# Repeated right after the question: small local models follow instructions
# at the end of the prompt far more reliably than rules in the system prompt.
ANSWER_INSTRUCTIONS = (
    "INSTRUCTIONS:\n"
    "- Answer only this question, at the depth it asks for. Leave out every part of the "
    "sources that it does not ask about.\n"
    "- If the answer is one single fact (a number, a name, a date), reply with one sentence.\n"
    "- Otherwise use exactly this layout: one short opening sentence, an empty line, then "
    "bullet points starting with '- ', one fact per bullet, each on its own line.\n"
    "- End every sentence and every bullet with the number of the source it comes from, "
    "like [1] or [2].\n\n"
    "LAYOUT EXAMPLE (the topic here is only an example; use the real facts from the sources):\n"
    "The library app lets students borrow books online [1].\n\n"
    "- Students search the catalogue and reserve a copy [1].\n"
    "- It sends a reminder two days before the due date [2].\n"
    "- It is built with React and Node.js [1]."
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
            f"QUESTION:\n{question}\n\n"
            f"{ANSWER_INSTRUCTIONS}"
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
        "options": {"temperature": temperature, "num_ctx": CONTEXT_WINDOW},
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


# ---------- general-purpose helpers (used by the Research Agent) ----------

def _completion_payload(system: str, user: str, stream: bool, max_tokens: int, temperature: float, num_ctx: int) -> dict:
    return {
        "model": LLM_MODEL,
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ],
        "stream": stream,
        "options": {"temperature": temperature, "num_ctx": num_ctx, "num_predict": max_tokens},
    }


def complete(
    system: str,
    user: str,
    max_tokens: int = 400,
    temperature: float = 0.2,
    num_ctx: int = CONTEXT_WINDOW,
) -> str:
    """One-shot completion with a custom system prompt and an output limit."""

    payload = _completion_payload(system, user, False, max_tokens, temperature, num_ctx)

    try:
        with urlopen(_build_request(payload), timeout=300) as response:
            result = json.loads(response.read().decode("utf-8"))
    except HTTPError as error:
        raise RuntimeError(f"Ollama API error: HTTP {error.code}") from error
    except URLError as error:
        raise RuntimeError("Cannot connect to Ollama. Make sure Ollama is running.") from error
    except TimeoutError as error:
        raise RuntimeError("Ollama request timed out.") from error

    return result.get("message", {}).get("content", "").strip()


def stream_complete(
    system: str,
    user: str,
    max_tokens: int = 900,
    temperature: float = 0.2,
    num_ctx: int = CONTEXT_WINDOW,
) -> Iterator[str]:
    """Streaming completion with a custom system prompt and an output limit."""

    payload = _completion_payload(system, user, True, max_tokens, temperature, num_ctx)

    try:
        with urlopen(_build_request(payload), timeout=300) as response:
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
        raise RuntimeError(f"Ollama API error: HTTP {error.code}") from error
    except URLError as error:
        raise RuntimeError("Cannot connect to Ollama. Make sure Ollama is running.") from error
    except TimeoutError as error:
        raise RuntimeError("Ollama request timed out.") from error
