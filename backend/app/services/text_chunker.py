
def chunk_text(
    pages: list,
    chunk_size: int = 1000,
    overlap: int = 200
) -> list:
    """
    Create overlapping, word-aware chunks.
    Preserve page numbers and avoid splitting words.
    """

    if chunk_size <= 0:
        raise ValueError("chunk_size must be greater than zero")

    if overlap < 0 or overlap >= chunk_size:
        raise ValueError(
            "overlap must be non-negative and smaller than chunk_size"
        )

    chunks = []
    chunk_index = 0

    for page in pages:
        text = page["text"].strip()

        if not text:
            continue

        page_number = page.get("page_number")
        words = text.split()

        start = 0

        while start < len(words):
            end = start
            current_length = 0

            # Build a chunk without breaking words
            while end < len(words):
                word_length = len(words[end])

                added_length = word_length
                if end > start:
                    added_length += 1

                if current_length + added_length > chunk_size:
                    break

                current_length += added_length
                end += 1

            # Allow a single long word rather than losing it
            if end == start:
                end += 1

            content = " ".join(words[start:end])

            chunks.append({
                "chunk_index": chunk_index,
                "page_number": page_number,
                "content": content
            })

            chunk_index += 1

            if end >= len(words):
                break

            # Retain complete words from the previous chunk
            overlap_length = 0
            next_start = end

            for index in range(end - 1, start - 1, -1):
                added_length = len(words[index])

                if overlap_length > 0:
                    added_length += 1

                if overlap_length + added_length > overlap:
                    break

                overlap_length += added_length
                next_start = index

            # Always guarantee forward progress
            if next_start <= start:
                next_start = end

            start = next_start

    return chunks
