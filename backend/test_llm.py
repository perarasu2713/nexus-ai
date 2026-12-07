
from app.services.llm_service import generate_answer

print("\n====================================")
print(" NEXUS AI LOCAL LLM TEST")
print("====================================")

question = "What is NEXUS AI and how does it work?"

context = """
NEXUS AI is an Enterprise Knowledge Intelligence Platform.
It uses Retrieval Augmented Generation to answer questions.
PDF text extraction preserves individual page numbers.
"""

try:
    print("\nQuestion:", question)
    print("\nGenerating answer using Qwen2.5 3B...\n")

    answer = generate_answer(
        question=question,
        context=context
    )

    print("NEXUS AI ANSWER:")
    print("------------------------------------")
    print(answer)
    print("------------------------------------")

    print("\nSTATUS: LOCAL LLM TEST PASSED!")

except Exception as error:
    print("\nLLM TEST FAILED")
    print("Error:", error)

print("\n====================================")
