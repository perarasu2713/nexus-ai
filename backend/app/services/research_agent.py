"""
NEXUS Research Agent: agentic RAG over a workspace's documents.

    plan      -> the LLM breaks the goal into focused research questions (JSON)
    research  -> for each question: hybrid search + cross-encoder re-rank,
                 then short cited findings, numbered against ONE global
                 source registry so citations stay consistent everywhere
    reflect   -> the LLM reviews its findings and may add ONE follow-up question
    write     -> a structured report is streamed, citing the same [n] numbers
    verify    -> grounding check of the report against every source used

Everything runs locally. Goals and reports are never written to logs.
"""

import logging
from uuid import UUID

from sqlalchemy.orm import Session

from app.models.document import Document
from app.services.advanced_rag import expand_to_parents, fused_retrieve, rerank
from app.services.llm_service import complete, generate_json

logger = logging.getLogger(__name__)

PASSAGES_PER_QUESTION = 4
NO_INFO = "no information found"
PASSAGE_CHARS = 900
SNIPPET_LENGTH = 220

AGENT_SYSTEM = (
    "You are NEXUS Research Agent, a meticulous analyst. You only use facts "
    "found in the numbered sources you are given and you never invent facts."
)


# ---------- 1. plan ----------

def plan_questions(goal: str, count: int) -> list[str]:
    prompt = (
        f"Research goal: {goal}\n\n"
        f"Break this goal into exactly {count} focused research questions that, answered "
        "together, fully cover it. Each question must be self-contained and ask about what "
        "the documents actually state: facts, names, lists, descriptions, tools, dates, numbers. "
        "Do NOT use subjective words such as 'most', 'best', 'strongest', 'most complex' or "
        "'impressive', and do not ask for opinions or contributions the documents may not state; "
        "the final report will make those judgements. Good example: 'Which projects are "
        "described, and which technologies does each one use?'. Order the questions from "
        "foundational to detailed. Every question must make sense ON ITS OWN: never refer to "
        "other questions or to 'each project listed', 'the above' or 'them'; name the subject "
        "explicitly (for example 'Which technologies are used in the candidate\'s projects?'). "
        "Stay strictly inside the subject of the goal: if the goal is about one project, every "
        "question must be about that project only.\n"
        'Return JSON exactly like: {"questions": ["...", "..."]}'
    )

    try:
        data = generate_json(
            "You are a research planner. Reply with JSON only.", prompt, temperature=0.3
        )
        raw = data.get("questions") if isinstance(data.get("questions"), list) else []
    except RuntimeError:
        logger.warning("Planning failed; using the goal as the only question.")
        raw = []

    questions, seen = [], set()
    for item in raw:
        text = " ".join(str(item).split())[:220]
        if len(text) >= 8 and text.lower() not in seen:
            seen.add(text.lower())
            questions.append(text)
        if len(questions) >= count:
            break

    return questions or [goal]


# ---------- 2. research ----------

class SourceRegistry:
    """One global numbering of every passage the agent reads."""

    def __init__(self, db: Session, workspace_id: UUID):
        self.db = db
        self.workspace_id = workspace_id
        self.by_chunk: dict[str, int] = {}
        self.sources: list[dict] = []
        self.chunks: list[dict] = []
        self.hits: dict[int, int] = {}
        self._filenames: dict[str, str] = {}

    def _filename(self, document_id: str) -> str:
        if document_id not in self._filenames:
            document = self.db.get(Document, UUID(document_id))
            self._filenames[document_id] = document.filename if document else "Unknown document"
        return self._filenames[document_id]

    def register(self, chunk: dict) -> int:
        key = chunk["chunk_id"]
        if key in self.by_chunk:
            index = self.by_chunk[key]
            self.hits[index] = self.hits.get(index, 0) + 1
            return index

        index = len(self.sources) + 1
        self.by_chunk[key] = index
        self.hits[index] = 1
        self.chunks.append(chunk)
        self.sources.append({
            "index": index,
            "chunk_id": chunk["chunk_id"],
            "document_id": chunk["document_id"],
            "filename": self._filename(chunk["document_id"]),
            "chunk_index": chunk["chunk_index"],
            "page_number": chunk["page_number"],
            "similarity_score": round(float(chunk.get("similarity_score") or 0), 4),
            "snippet": " ".join(chunk["content"].split())[:SNIPPET_LENGTH],
        })
        return index


def research_question(registry: SourceRegistry, question: str, document_id=None) -> dict:
    """Retrieve, re-rank and write short cited findings for one question."""

    candidates, _ = fused_retrieve(registry.db, [question], str(registry.workspace_id), document_id)
    passages, _ = rerank(question, candidates, PASSAGES_PER_QUESTION)
    # Small-to-big: small documents are read in full so no detail is missed.
    passages = expand_to_parents(registry.db, passages, max_total=8)

    if not passages:
        return {"finding": "No relevant information was found in the documents.", "sources": []}

    numbered = []
    used = []
    for chunk in passages:
        index = registry.register(chunk)
        used.append(index)
        numbered.append(f"[{index}]\n{chunk['content'][:PASSAGE_CHARS]}")

    prompt = (
        "SOURCES:\n" + "\n\n".join(numbered) + "\n\n"
        f"RESEARCH QUESTION: {question}\n\n"
        "Write 2 to 5 short bullet points with the facts from these sources that answer THIS "
        "question, even if they only answer part of it. Stay strictly on the subject of the "
        "question: if it asks about one project, use only lines about that project, and leave out "
        "skills, education, experience, certifications, contact details and other projects unless "
        "the question asks for them. Copy names, tools, titles and numbers exactly as written. End "
        "every bullet with its citation number in square brackets, for example [3], using the exact "
        "source numbers shown above. Only if NONE of the sources mentions anything related, write "
        "the single bullet: '- No information found in the documents.'"
    )

    finding = complete(AGENT_SYSTEM, prompt, max_tokens=300)

    return {
        "finding": finding or "- No information found in the documents.",
        "sources": [registry.sources[i - 1] for i in used],
    }


# ---------- 3. reflect ----------

def reflect(goal: str, findings: list[dict]) -> str | None:
    """
    Return one follow-up question if an important gap remains, otherwise None.

    Self-correction first: if a question found nothing, the agent rewrites it in
    simpler, broader words (closer to how documents phrase things) and retries.
    """

    asked = {f["question"].lower() for f in findings}
    missing = [f for f in findings if NO_INFO in f["finding"].lower()]

    if missing:
        prompt = (
            f"Research goal: {goal}\n"
            f"This research question found nothing in the documents: {missing[0]['question']}\n\n"
            "Rewrite it as ONE simpler, broader search question that uses plain words a "
            "document would likely contain (for example 'Which projects are listed?'). "
            "Remove subjective words such as 'most', 'best' or 'strongest'.\n"
            'Return JSON exactly like: {"follow_up": "..."}'
        )
        try:
            data = generate_json("You rewrite search questions. Reply with JSON only.", prompt, temperature=0.2)
            rewritten = " ".join(str(data.get("follow_up") or "").split())[:220]
            if len(rewritten) >= 8 and rewritten.lower() not in asked:
                return rewritten
        except RuntimeError:
            pass

    notes = "\n\n".join(f"Q: {f['question']}\n{f['finding']}" for f in findings)
    prompt = (
        f"Research goal: {goal}\n\nFINDINGS SO FAR:\n{notes}\n\n"
        "Is an important part of the goal still unanswered? If yes, write ONE new, specific "
        "research question that would fill the biggest gap (it must differ from the questions "
        "above and stay strictly inside the subject of the goal). If the findings already cover "
        "the goal well, return an empty string.\n"
        'Return JSON exactly like: {"follow_up": "..."}'
    )

    try:
        data = generate_json("You review research for gaps. Reply with JSON only.", prompt, temperature=0.2)
    except RuntimeError:
        return None

    follow_up = " ".join(str(data.get("follow_up") or "").split())[:220]

    if len(follow_up) < 8 or follow_up.lower() in asked:
        return None

    return follow_up


# ---------- 4. write ----------

REPORT_SYSTEM = (
    "You are NEXUS Research Agent, a senior analyst who writes clear, natural, accurate research "
    "reports in Markdown, as polished as a top consultant's brief. You write ONLY about the subject "
    "of the research goal. Use only the facts in the research notes, copy names, tools, titles and "
    "figures exactly, and keep every citation number exactly as it appears in the notes, like [2]. "
    "Never invent facts or citations and never contradict yourself."
)


def _usable(findings: list[dict]) -> list[dict]:
    return [f for f in findings if NO_INFO not in f["finding"].lower()]


def report_prompt(goal: str, findings: list[dict], registry: SourceRegistry | None = None) -> str:
    """
    The writer works only from the per-question findings. They were extracted
    from the full source passages for each question, so they are accurate and
    already limited to what the goal asks; the writer never sees unrelated
    parts of a document (for example the rest of a resume) and cannot pad the
    report with them.
    """

    usable = _usable(findings)
    notes = "\n\n".join(f"### {f['question']}\n{f['finding']}" for f in usable) or "(none)"

    return (
        f"RESEARCH GOAL: {goal}\n\n"
        f"RESEARCH NOTES (one block per research question, each fact already cited):\n{notes}\n\n"
        "Write the final report in Markdown with this structure:\n"
        "# <a short, specific title naming the subject of the goal>\n"
        "A 2-3 sentence opening paragraph that directly answers the goal.\n"
        "Then one ## section for each research question above, in the same order, with a short "
        "heading that names its topic (for example 'What it does', 'Technologies used', 'Key "
        "benefits'), containing 2-6 bullet points from that block's notes. Every bullet ends with "
        "its citation(s), like [1] or [2][4]. Merge duplicate facts instead of repeating them.\n"
        "Finish with ## Conclusion: 1-3 sentences about the goal's subject only.\n"
        "STRICT SCOPE: write only about what the goal asks. If the goal is about one project, do "
        "not add sections or bullets about skills, education, experience, certifications, other "
        "projects or personal details. Do not add a Gaps section. Only if the notes contain nothing "
        "for the goal, say so in one sentence."
    )
