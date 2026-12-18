"""Writes a DRAFT gold set for AI-01..AI-03 into AI_Gold_Cases.xlsx (topics, report questions, search queries).

The draft is a starting point for the team: every row is marked author = "draft" and must be reviewed (and the
author column replaced by the member who accepts it) before the measured run counts. Only empty input cells are
filled, so a case the team already wrote is never overwritten.
"""
import os

from openpyxl import load_workbook

HERE = os.path.dirname(os.path.abspath(__file__))
BOOK = os.path.join(HERE, "AI_Gold_Cases.xlsx")
YEARS = (2019, 2025)
AUTHOR = "draft"
NOTE = "Draft 05/12/2026, team to review"

# 20 computing topics; AI-02 uses all of them, AI-01 the first 15, AI-03 one query per topic.
TOPICS = [
    "federated learning privacy",
    "retrieval-augmented generation",
    "graph neural networks for recommendation",
    "hallucination in large language models",
    "code generation with large language models",
    "adversarial robustness of deep neural networks",
    "vision transformers for medical image segmentation",
    "explainable artificial intelligence in healthcare",
    "knowledge graph completion",
    "automated program repair",
    "task offloading in edge computing",
    "smart contract vulnerability detection",
    "deep learning intrusion detection",
    "Vietnamese natural language processing",
    "multimodal sentiment analysis",
    "continual learning and catastrophic forgetting",
    "neural architecture search",
    "time series anomaly detection",
    "intelligent tutoring systems",
    "low-resource machine translation",
]

QUESTIONS = [
    "How do federated learning methods protect client data privacy, and what accuracy cost do they report?",
    "Which retrieval strategies most improve the factual accuracy of retrieval-augmented generation?",
    "How do graph neural networks improve recommendation quality compared with matrix factorization?",
    "What methods are used to detect and reduce hallucination in large language models?",
    "How well do large language models generate correct code, and how is that correctness evaluated?",
    "Which defenses improve the adversarial robustness of deep neural networks, and at what cost to clean accuracy?",
    "How do vision transformers compare with convolutional networks for medical image segmentation?",
    "Which explainable AI techniques are used in clinical decision support, and how are the explanations evaluated?",
    "Which embedding models perform best for knowledge graph completion, and on which benchmarks?",
    "How effective are learning-based approaches to automated program repair on real-world bug benchmarks?",
    "Which optimisation approaches are used for task offloading in edge computing, and what do they minimise?",
    "Which techniques detect vulnerabilities in smart contracts, and how do static and learning-based tools compare?",
    "How accurate are deep learning intrusion detection systems on public datasets, and what limits their deployment?",
    "What resources and models exist for Vietnamese natural language processing tasks?",
    "How are text, audio and visual signals fused in multimodal sentiment analysis?",
]

QUERIES = [
    "privacy-preserving federated learning",
    "RAG retrieval augmented LLM",
    "GNN recommender system",
    "LLM hallucination detection",
    "LLM code generation benchmark",
    "adversarial training robustness",
    "transformer medical image segmentation",
    "explainable AI clinical decision support",
    "knowledge graph embedding link prediction",
    "neural automated program repair",
    "edge computing offloading optimization",
    "smart contract vulnerability detection",
    "intrusion detection deep learning",
    "Vietnamese NLP",
    "multimodal sentiment fusion",
    "catastrophic forgetting continual learning",
    "neural architecture search",
    "time series anomaly detection deep learning",
    "intelligent tutoring system",
    "low-resource neural machine translation",
]


def header(ws):
    return {c.value: c.column for c in ws[1] if c.value}


def fill(ws, rows):
    col = header(ws)
    n = 0
    for r in range(2, ws.max_row + 1):
        if not ws.cell(r, col["case_id"]).value or not rows:
            continue
        values = rows.pop(0)
        if any(ws.cell(r, col[k]).value not in (None, "") for k in values if k in col and k not in ("author", "note")):
            continue
        for k, v in values.items():
            if k in col and ws.cell(r, col[k]).value in (None, ""):
                ws.cell(r, col[k]).value = v
        n += 1
    return n


def main():
    wb = load_workbook(BOOK)
    a1 = [dict(query=q, topic=t, year_from=YEARS[0], year_to=YEARS[1], language="en", author=AUTHOR, note=NOTE)
          for q, t in zip(QUESTIONS, TOPICS)]
    a2 = [dict(topic=t, year_from=YEARS[0], year_to=YEARS[1], author=AUTHOR, note=NOTE) for t in TOPICS]
    a3 = [dict(query=q, author=AUTHOR, note=NOTE) for q in QUERIES]
    print("AI-01", fill(wb["AI-01 Cases"], a1), "AI-02", fill(wb["AI-02 Topics"], a2), "AI-03", fill(wb["AI-03 Queries"], a3))
    wb.save(BOOK)


if __name__ == "__main__":
    main()
