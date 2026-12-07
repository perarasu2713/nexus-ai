
from pathlib import Path
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

output_path = Path("test_documents/sample.pdf")

pdf = canvas.Canvas(str(output_path), pagesize=A4)

pdf.setTitle("NEXUS AI PDF Processing Test")

pdf.drawString(60, 780, "NEXUS AI PDF Processing Test")

pdf.drawString(
    60, 740,
    "NEXUS AI is an Enterprise Knowledge Intelligence Platform."
)

pdf.drawString(
    60, 710,
    "It uses Retrieval Augmented Generation to answer questions."
)

pdf.drawString(
    60, 680,
    "PDF text extraction preserves individual page numbers."
)

pdf.save()

print("Sample PDF created successfully!")
