
from pathlib import Path

from pypdf import PdfReader
from docx import Document


def extract_pdf_text(file_path: str) -> list:
    """Extract text from each PDF page."""

    reader = PdfReader(file_path)

    extracted_pages = []

    for page_number, page in enumerate(reader.pages, start=1):
        text = page.extract_text() or ""

        extracted_pages.append({
            "page_number": page_number,
            "text": text.strip()
        })

    return extracted_pages


def extract_docx_text(file_path: str) -> list:
    """Extract text from a DOCX document."""

    document = Document(file_path)

    paragraphs = [
        paragraph.text.strip()
        for paragraph in document.paragraphs
        if paragraph.text.strip()
    ]

    full_text = "\n".join(paragraphs)

    return [{
        "page_number": None,
        "text": full_text
    }]


def process_document(file_path: str) -> dict:
    """Process PDF or DOCX and return extracted text."""

    path = Path(file_path)

    if not path.exists():
        raise FileNotFoundError(
            f"Document not found: {file_path}"
        )

    extension = path.suffix.lower()

    if extension == ".pdf":
        pages = extract_pdf_text(file_path)
        file_type = "pdf"

    elif extension == ".docx":
        pages = extract_docx_text(file_path)
        file_type = "docx"

    else:
        raise ValueError(
            "Unsupported file format. Only PDF and DOCX are supported."
        )

    full_text = "\n".join(
        page["text"] for page in pages
    )

    return {
        "filename": path.name,
        "file_type": file_type,
        "total_pages": len(pages) if file_type == "pdf" else None,
        "pages": pages,
        "full_text": full_text,
        "character_count": len(full_text)
    }
