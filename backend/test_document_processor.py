
from app.services.document_processor import process_document

file_path = "test_documents/sample.pdf"

print("\n====================================")
print(" NEXUS AI PDF EXTRACTION TEST")
print("====================================")

try:
    result = process_document(file_path)

    print("\nFilename:", result["filename"])
    print("File type:", result["file_type"])
    print("Total pages:", result["total_pages"])
    print("Character count:", result["character_count"])

    print("\nEXTRACTED PAGE CONTENT:")

    for page in result["pages"]:
        print("\nPage:", page["page_number"])
        print("------------------------------------")
        print(page["text"])

    print("\nSTATUS: PDF PROCESSED SUCCESSFULLY!")

except Exception as error:
    print("\nPDF PROCESSING FAILED")
    print("Error:", error)

print("\n====================================")
