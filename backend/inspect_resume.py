
from app.database import SessionLocal
from sqlalchemy import text

db = SessionLocal()

try:
    query = text("""
        SELECT
            d.id::text AS document_id,
            d.status,
            c.chunk_index,
            c.page_number,
            c.content
        FROM public.documents d
        LEFT JOIN public.document_chunks c
            ON c.document_id = d.id
        WHERE d.filename = :filename
        ORDER BY c.chunk_index
    """)

    rows = db.execute(
        query,
        {"filename": "Amazon_Resume.pdf"}
    ).fetchall()

    for row in rows:
        print("\n========== RESUME CHUNK ==========")
        print("Document ID:", row.document_id)
        print("Status:", row.status)
        print("Chunk index:", row.chunk_index)
        print("Page number:", row.page_number)
        print("\nExtracted content:\n")
        print(row.content)

    print("\nTotal chunks:", len(rows))

finally:
    db.close()
