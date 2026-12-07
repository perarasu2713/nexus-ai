
import json
from urllib.request import Request, urlopen
from urllib.error import URLError, HTTPError


OLLAMA_API_URL = "http://localhost:11434/api/chat"

LLM_MODEL = "qwen2.5:3b"


def generate_answer(
    question: str,
    context: str
) -> str:
    """
    Generate an answer using the local Ollama LLM.
    Answers are grounded in the supplied document context.
    """

    if not question or not question.strip():
        raise ValueError("Question cannot be empty.")

    if not context or not context.strip():
        raise ValueError("Document context cannot be empty.")

    payload = {
        "model": LLM_MODEL,
        "messages": [
            {
                "role": "system",
                "content": (
                    "You are NEXUS AI, an enterprise document "
                    "intelligence assistant. Answer questions "
                    "using only the supplied document context. "
                    "If the answer is not present in the context, "
                    "clearly say that the documents do not contain "
                    "enough information. Do not invent facts."
                )
            },
            {
                "role": "user",
                "content": (
                    f"DOCUMENT CONTEXT:\n{context}\n\n"
                    f"QUESTION:\n{question}"
                )
            }
        ],
        "stream": False,
        "options": {
            "temperature": 0.2
        }
    }

    request = Request(
        OLLAMA_API_URL,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST"
    )

    try:
        with urlopen(request, timeout=180) as response:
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
