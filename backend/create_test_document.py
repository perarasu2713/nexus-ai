
from docx import Document

document = Document()

document.add_heading(
    "NEXUS AI Document Processing Test",
    level=1
)

document.add_paragraph(
    "NEXUS AI is an Enterprise Knowledge Intelligence Platform."
)

document.add_paragraph(
    "It uses Retrieval Augmented Generation to answer "
    "questions using uploaded documents."
)

document.add_paragraph(
    "The platform supports PDF and DOCX document processing."
)

document.add_paragraph(
    "The extracted content will later be converted into "
    "smaller chunks and numerical embeddings."
)

document.save("test_documents/sample.docx")

print("Sample DOCX document created successfully!")
