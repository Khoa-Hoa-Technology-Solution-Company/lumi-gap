# Phiếu chấm bài khởi đầu (seeds-v1)

Đi kèm [bản thiết kế](2026-12-22-brief-seed-papers-from-openalex-design.md) §9. Tạo bằng `pnpm --filter backend eval:brief-seeds` ngày 2026-12-22.

Hai người chấm độc lập, mỗi người một bản sao. Ghi `1` (đúng), `0` (sai) hoặc `?` (cần mở bài mới biết).

- **topic ok**: bài có thuộc chủ đề không? Tên chủ đề của OpenAlex có khi lệch nội dung (ví dụ "Topic Modeling" chứa phần lớn bài về mô hình ngôn ngữ
  lớn). Trường hợp đó ghi `0` kèm chữ `tên`, để tách lỗi chọn bài khỏi lỗi đặt tên chủ đề.
- **lens ok**: bài có thật sự làm loại nghiên cứu đó không? Dấu `–` là không cần chấm.
  - `field-validation`: đánh giá trong điều kiện thực tế hoặc với dữ liệu thu ngoài phòng thí nghiệm.
  - `reproducibility`: tái lập, chạy lại hoặc kiểm tra tính tái lập của kết quả.
  - `transfer`: dùng phương pháp trên miền hoặc bộ dữ liệu khác với lúc xây dựng.

Mức cần đạt: topic ok ≥ 90%, lens ok ≥ 60%.

## T10028 Topic Modeling (Artificial Intelligence), 59581 eligible papers

Lens papers: field-validation: 3 used of 99 matches; reproducibility: 3 used of 193 matches; transfer: 3 used of 428 matches

| chosen as | in the briefs | year | cited | title | topic ok | lens ok |
|---|---|---|---|---|---|---|
| field-validation | field-validation | 2024 | 70 | [AKEW: Assessing Knowledge Editing in the Wild](https://openalex.org/W4404783234) |  |  |
| field-validation | field-validation | 2025 | 121 | [NaturalReasoning: Reasoning in the Wild with 2.8M Challenging Questions](https://openalex.org/W4407760043) |  |  |
| field-validation | field-validation | 2025 | 355 | [WildBench: Benchmarking LLMs with Challenging Tasks from Real Users in the Wild](https://openalex.org/W4399511950) |  |  |
| reproducibility | reproducibility | 2024 | 448 | [Lessons from the Trenches on Reproducible Evaluation of Language Models](https://openalex.org/W4398879428) |  |  |
| reproducibility | reproducibility | 2026 | 5 | [HRIS Validation I: Stability Under Perturbation A Reproducible Evaluation of Basin Retention in Language Model Inference](https://openalex.org/W7149606413) |  |  |
| reproducibility | reproducibility | 2025 | 12 | [On The Reproducibility Limitations of RAG Systems](https://openalex.org/W4416258746) |  |  |
| transfer | transfer | 2024 | 150 | [Getting the most out of your tokenizer for pre-training and domain adaptation](https://openalex.org/W4391555698) |  |  |
| transfer | transfer | 2025 | 34 | [ThinkBench: Dynamic Out-of-Distribution Evaluation for Robust LLM Reasoning](https://openalex.org/W4414838811) |  |  |
| transfer | transfer | 2024 | 82 | [SaulLM-54B & SaulLM-141B: Scaling Up Domain Adaptation for the Legal Domain](https://openalex.org/W4415800806) |  |  |
| representative | all | 2024 | 33531 | [The Llama 3 Herd of Models](https://openalex.org/W4401306886) |  | – |
| representative | all | 2025 | 21100 | [DeepSeek-R1 incentivizes reasoning in LLMs through reinforcement learning](https://openalex.org/W4414281281) |  | – |

## T10456 Multi-Agent Systems and Negotiation (Artificial Intelligence), 4160 eligible papers

Lens papers: field-validation: 0 used of 2 matches; reproducibility: 1 used of 9 matches; transfer: 0 used of 2 matches

| chosen as | in the briefs | year | cited | title | topic ok | lens ok |
|---|---|---|---|---|---|---|
| reproducibility | reproducibility | 2025 | 6 | [Reproducibility Study of Cooperation, Competition, and Maliciousness: LLM-Stakeholders Interactive Negotiation](https://openalex.org/W4414838829) |  |  |
| representative | all | 2024 | 5117 | [MetaGPT: Meta Programming for A Multi-Agent Collaborative Framework](https://openalex.org/W4385963839) |  | – |
| representative | all | 2025 | 1660 | [Why Do Multi-Agent LLM Systems Fail?](https://openalex.org/W7196981818) |  | – |
| representative | all | 2024 | 1339 | [AgentVerse: Facilitating Multi-Agent Collaboration and Exploring Emergent Behaviors](https://openalex.org/W4386081870) |  | – |
| representative | all | 2024 | 608 | [A Dynamic LLM-Powered Agent Network for Task-Oriented Agent Collaboration](https://openalex.org/W4387356327) |  | – |
| representative | field-validation, transfer | 2024 | 490 | [LLM Multi-Agent Systems: Challenges and Open Problems](https://openalex.org/W4391631536) |  | – |

## T10927 Access Control and Trust (Computer Networks and Communications), 4685 eligible papers

Lens papers: field-validation: 0 used of 0 matches; reproducibility: 0 used of 12 matches; transfer: 0 used of 4 matches

| chosen as | in the briefs | year | cited | title | topic ok | lens ok |
|---|---|---|---|---|---|---|
| representative | all | 2024 | 265 | [Cedar: A New Language for Expressive, Fast, Safe, and Analyzable Authorization](https://openalex.org/W4396242236) |  | – |
| representative | all | 2025 | 247 | [Authenticated Delegation and Authorized AI Agents](https://openalex.org/W4406549441) |  | – |
| representative | all | 2025 | 140 | [Contextual Agent Security: A Policy for Every Purpose](https://openalex.org/W4411091733) |  | – |
| representative | all | 2025 | 137 | [Zero-trust based dynamic access control for cloud computing](https://openalex.org/W4407597461) |  | – |
| representative | all | 2024 | 133 | [Trustworthy AI: Securing Sensitive Data in Large Language Models](https://openalex.org/W4405107520) |  | – |

## T11714 Multimodal Machine Learning Applications (Computer Vision and Pattern Recognition), 28890 eligible papers

Lens papers: field-validation: 3 used of 111 matches; reproducibility: 1 used of 56 matches; transfer: 3 used of 214 matches

| chosen as | in the briefs | year | cited | title | topic ok | lens ok |
|---|---|---|---|---|---|---|
| field-validation | field-validation | 2026 | 10 | [Harnessing Streaming Video in the Wild](https://openalex.org/W7164029922) |  |  |
| field-validation | field-validation | 2024 | 123 | [ChartGemma: Visual Instruction-tuning for Chart Reasoning in the Wild](https://openalex.org/W4400434413) |  |  |
| field-validation | field-validation | 2025 | 26 | [WAFFLE: Multimodal Floorplan Understanding in the Wild](https://openalex.org/W4409264008) |  |  |
| reproducibility | reproducibility | 2025 | 13 | [Benchmark Granularity and Model Robustness for Image-Text Retrieval: A Reproducibility Study](https://openalex.org/W4412377132) |  |  |
| transfer | transfer | 2025 | 72 | [On the Out-Of-Distribution Generalization of Large Multimodal Models](https://openalex.org/W4413145849) |  |  |
| transfer | transfer | 2025 | 14 | [Domain Adaptation of VLM for Soccer Video Understanding](https://openalex.org/W4414197608) |  |  |
| transfer | transfer | 2024 | 16 | [Benchmarking Out-of-Distribution Detection in Visual Question Answering](https://openalex.org/W4394597438) |  |  |
| representative | all | 2024 | 7504 | [Improved Baselines with Visual Instruction Tuning](https://openalex.org/W4402727764) |  | – |
| representative | all | 2024 | 6806 | [Qwen2-VL: Enhancing Vision-Language Model's Perception of the World at Any Resolution](https://openalex.org/W4403853618) |  | – |
| representative | reproducibility | 2024 | 6021 | [Gemini 1.5: Unlocking multimodal understanding across millions of tokens of context](https://openalex.org/W4392679398) |  | – |
| representative | reproducibility | 2024 | 5469 | [MiniGPT-4: Enhancing Vision-Language Understanding with Advanced Large Language Models](https://openalex.org/W4366850747) |  | – |

## T11937 Research Data Management Practices (Information Systems), 6506 eligible papers

Lens papers: field-validation: 0 used of 1 matches; reproducibility: 3 used of 144 matches; transfer: 0 used of 0 matches

| chosen as | in the briefs | year | cited | title | topic ok | lens ok |
|---|---|---|---|---|---|---|
| reproducibility | reproducibility | 2025 | 7 | [Reproducibility, replicability, and robustness in corpus linguistics](https://openalex.org/W4411240164) |  |  |
| reproducibility | reproducibility | 2025 | 7 | [Transparency, reproducibility, and replicability in human resource management research](https://openalex.org/W4410747031) |  |  |
| reproducibility | reproducibility | 2024 | 73 | [nhanesA: achieving transparency and reproducibility in NHANES research](https://openalex.org/W4394840543) |  |  |
| representative | all | 2024 | 629 | [Database Resources of the National Genomics Data Center, China National Center for Bioinformation in 2025](https://openalex.org/W4404252677) |  | – |
| representative | all | 2025 | 597 | [The GSA Family in 2025: A Broadened Sharing Platform for Multi-omics and Multimodal Data](https://openalex.org/W4413680442) |  | – |
| representative | field-validation, transfer | 2024 | 283 | [COCONUT 2.0: a comprehensive overhaul and curation of the collection of open natural products database](https://openalex.org/W4404707456) |  | – |
| representative | field-validation, transfer | 2025 | 211 | [The IPD-IMGT/HLA database: recent developments in sequence submission](https://openalex.org/W4416308727) |  | – |
| representative | field-validation, transfer | 2024 | 136 | [Croissant: A Metadata Format for ML-Ready Datasets](https://openalex.org/W4393336166) |  | – |

## T11986 Scientific Computing and Data Management (Information Systems and Management), 3920 eligible papers

Lens papers: field-validation: 1 used of 2 matches; reproducibility: 3 used of 239 matches; transfer: 0 used of 3 matches

| chosen as | in the briefs | year | cited | title | topic ok | lens ok |
|---|---|---|---|---|---|---|
| field-validation | field-validation | 2024 | 61 | [EEGManyPipelines: A Large-scale, Grassroots Multi-analyst Study of Electroencephalography Analysis Practices in the Wild](https://openalex.org/W4389046585) |  |  |
| reproducibility | reproducibility | 2024 | 73 | [A framework for evaluating reproducibility and replicability in economics](https://openalex.org/W4400190764) |  |  |
| reproducibility | reproducibility | 2025 | 8 | [A Brief Glossary of Terms about Repeatability: Replicability, Robustness, and Reproducibility](https://openalex.org/W4416928836) |  |  |
| reproducibility | reproducibility | 2024 | 5 | [Perceived problems, causes, and solutions of finance research reproducibility and replicability: A pre-registered report](https://openalex.org/W4403524754) |  |  |
| representative | all | 2024 | 2180 | [The EMBL-EBI Job Dispatcher sequence analysis tools framework in 2024](https://openalex.org/W4394694796) |  | – |
| representative | all | 2024 | 1334 | [The Galaxy platform for accessible, reproducible, and collaborative data analyses: 2024 update](https://openalex.org/W4398182689) |  | – |
| representative | field-validation, transfer | 2025 | 594 | [ScienceAgentBench: Toward Rigorous Assessment of Language Agents for Data-Driven Scientific Discovery](https://openalex.org/W4403324055) |  | – |
| representative | field-validation, transfer | 2024 | 425 | [REFORMS: Consensus-based Recommendations for Machine-learning-based Science](https://openalex.org/W4396541948) |  | – |
| representative | transfer | 2024 | 381 | [OmicShare tools: A zero‐code interactive online platform for biological data analysis and visualization](https://openalex.org/W4401276428) |  | – |

## T12002 Computability, Logic, AI Algorithms (Computational Theory and Mathematics), 2843 eligible papers

Lens papers: field-validation: 0 used of 0 matches; reproducibility: 0 used of 1 matches; transfer: 0 used of 2 matches

| chosen as | in the briefs | year | cited | title | topic ok | lens ok |
|---|---|---|---|---|---|---|
| representative | all | 2026 | 89 | [From Entropy to Epiplexity: Rethinking Information for Computationally Bounded Intelligence](https://openalex.org/W7118612177) |  | – |
| representative | all | 2024 | 71 | [Language Generation in the Limit](https://openalex.org/W4415797308) |  | – |
| representative | all | 2024 | 65 | [How Powerful are Decoder-Only Transformer Neural Models?](https://openalex.org/W4402352920) |  | – |
| representative | all | 2026 | 56 | [Axiomatic Emergence AC; The Physical Origin of Mathematical Structures from Information and Computation](https://openalex.org/W7126093040) |  | – |
| representative | all | 2026 | 50 | [Axiomatic Emergence AD; Why Does Mathematics Work? The Physical Foundation of Information, Computability, and Description Boundaries](https://openalex.org/W7126180343) |  | – |

## T12127 Software System Performance and Reliability (Computer Networks and Communications), 9104 eligible papers

Lens papers: field-validation: 2 used of 9 matches; reproducibility: 0 used of 30 matches; transfer: 3 used of 10 matches

| chosen as | in the briefs | year | cited | title | topic ok | lens ok |
|---|---|---|---|---|---|---|
| field-validation | field-validation | 2025 | 130 | [KVCache Cache in the Wild: Characterizing and Optimizing KVCache Cache at a Large Cloud Provider](https://openalex.org/W4415133953) |  |  |
| field-validation | field-validation | 2026 | 6 | [Evaluating Agentic AI in the Wild: Failure Modes, Drift Patterns, and a Production Evaluation Framework](https://openalex.org/W7159585220) |  |  |
| transfer | transfer | 2025 | 18 | [LogAction: Consistent Cross-system Anomaly Detection through Logs via Active Domain Adaptation](https://openalex.org/W7125955208) |  |  |
| transfer | transfer | 2025 | 6 | [SSDALog: Semi-Supervised Domain Adaptation for Incremental Log-Based Anomaly Detection](https://openalex.org/W4411799670) |  |  |
| transfer | transfer | 2025 | 9 | [UDA-RCL: Unsupervised Domain Adaptation for Microservice Root Cause Localization Utilizing Multimodal Data](https://openalex.org/W4417508611) |  |  |
| representative | all | 2024 | 543 | [Automatic Root Cause Analysis via Large Language Models for Cloud Incidents](https://openalex.org/W4394946189) |  | – |
| representative | all | 2024 | 320 | [Exploring LLM-Based Agents for Root Cause Analysis](https://openalex.org/W4400484653) |  | – |
| representative | field-validation, reproducibility | 2025 | 319 | [BurstGPT: A Real-World Workload Dataset to Optimize LLM Serving Systems](https://openalex.org/W4412875469) |  | – |
| representative | reproducibility | 2024 | 308 | [RCAgent: Cloud Root Cause Analysis by Autonomous Agents with Tool-Augmented Large Language Models](https://openalex.org/W4403582420) |  | – |
| representative | reproducibility | 2024 | 239 | [LILAC: Log Parsing using LLMs with Adaptive Parsing Cache](https://openalex.org/W4400583111) |  | – |

## T12162 Cellular Automata and Applications (Computational Theory and Mathematics), 1419 eligible papers

Lens papers: field-validation: 0 used of 0 matches; reproducibility: 0 used of 4 matches; transfer: 0 used of 1 matches

| chosen as | in the briefs | year | cited | title | topic ok | lens ok |
|---|---|---|---|---|---|---|
| representative | all | 2025 | 49 | [Automating the Search for Artificial Life With Foundation Models](https://openalex.org/W4414035745) |  | – |
| representative | all | 2024 | 46 | [Elementary Cellular Automata with Memory](https://openalex.org/W2621145338) |  | – |
| representative | all | 2025 | 39 | [Cosmology of Infinite Self-Reference H: Phase Transitions and Emergence of Mathematical Structures in a Discrete Constrained Cosmos](https://openalex.org/W7105532638) |  | – |
| representative | all | 2025 | 31 | [Flow-Lenia: Emergent Evolutionary Dynamics in Mass Conservative Continuous Cellular Automata](https://openalex.org/W4409924315) |  | – |
| representative | all | 2025 | 30 | [Intelligence at the Edge of Chaos](https://openalex.org/W4403884055) |  | – |

## T14222 Knowledge Management and Technology (Information Systems and Management), 663 eligible papers

Lens papers: field-validation: 0 used of 0 matches; reproducibility: 0 used of 2 matches; transfer: 0 used of 0 matches

| chosen as | in the briefs | year | cited | title | topic ok | lens ok |
|---|---|---|---|---|---|---|
| representative | all | 2024 | 211 | [Entropic Artificial Intelligence and Knowledge Transfer](https://openalex.org/W4396836380) |  | – |
| representative | all | 2024 | 159 | [AI-empowered KM processes for decision-making: empirical evidence from worldwide organisations](https://openalex.org/W4404505681) |  | – |
| representative | all | 2025 | 121 | [Artificial intelligence in knowledge management: Identifying and addressing the key implementation challenges](https://openalex.org/W4410020076) |  | – |
| representative | all | 2024 | 106 | [Generative AI as source of change of knowledge management paradigm](https://openalex.org/W4399035759) |  | – |
| representative | all | 2025 | 101 | [Knowledge Management in a World of Generative AI: Impact and Implications](https://openalex.org/W4407881086) |  | – |

## T14414 Artificial Intelligence in Education (Education), 59710 eligible papers

Lens papers: field-validation: 3 used of 13 matches; reproducibility: 0 used of 31 matches; transfer: 0 used of 2 matches

| chosen as | in the briefs | year | cited | title | topic ok | lens ok |
|---|---|---|---|---|---|---|
| field-validation | field-validation | 2024 | 6 | [AI in the wild: How students are using generative AI in their learning](https://openalex.org/W4394870582) |  |  |
| field-validation | field-validation | 2026 | 36 | [Assessing the Quality of AI-Generated Exams: A Large-Scale Field Study](https://openalex.org/W7139043635) |  |  |
| field-validation | field-validation | 2025 | 30 | [Do Students Rely on AI? Analysis of Student-ChatGPT Conversations from a Field Study](https://openalex.org/W4415195223) |  |  |
| representative | all | 2024 | 2448 | [Embracing the future of Artificial Intelligence in the classroom: the relevance of AI literacy, prompt engineering, and critical thinking in modern education](https://openalex.org/W4392773210) |  | – |
| representative | all | 2025 | 2391 | [Your Brain on ChatGPT: Accumulation of Cognitive Debt when Using an AI Assistant for Essay Writing Task](https://openalex.org/W4417258000) |  | – |
| representative | reproducibility, transfer | 2025 | 2280 | [Generative AI without guardrails can harm learning: Evidence from high school mathematics](https://openalex.org/W4411627694) |  | – |
| representative | reproducibility, transfer | 2025 | 1437 | [The Impact of Artificial Intelligence (AI) on Students’ Academic Development](https://openalex.org/W4408302972) |  | – |
| representative | reproducibility, transfer | 2024 | 1287 | [AI‐driven adaptive learning for sustainable educational transformation](https://openalex.org/W4403102965) |  | – |

## T13999 Digital Rights Management and Security (Information Systems), 228 eligible papers

Lens papers: field-validation: 0 used of 0 matches; reproducibility: 0 used of 0 matches; transfer: 0 used of 0 matches

| chosen as | in the briefs | year | cited | title | topic ok | lens ok |
|---|---|---|---|---|---|---|
| representative | all | 2025 | 63 | [Compliance-by-Design Micro-Licensing for AI-Generated Content in Social Commerce Using C2PA Content Credentials and W3C ODRL Policies](https://openalex.org/W7124179789) |  | – |
| representative | all | 2024 | 28 | [CORELOCKER: Neuron-level Usage Control](https://openalex.org/W4402263968) |  | – |
| representative | all | 2024 | 13 | [Integrating Content Authenticity with DASH Video Streaming](https://openalex.org/W4394881793) |  | – |
| representative | all | 2026 | 9 | [Enabling Live Video Provenance and Authenticity: A C2PA-Based System With TPM-Based Security for Livestreaming Platforms](https://openalex.org/W7147407270) |  | – |
| representative | all | 2024 | 9 | [Automated Over-the-Top Service Copyright Distribution Management System Using the Open Digital Rights Language](https://openalex.org/W4390818643) |  | – |

## T12357 Digital Media Forensic Detection (Computer Vision and Pattern Recognition), 8536 eligible papers

Lens papers: field-validation: 3 used of 62 matches; reproducibility: 0 used of 8 matches; transfer: 3 used of 151 matches

| chosen as | in the briefs | year | cited | title | topic ok | lens ok |
|---|---|---|---|---|---|---|
| field-validation | field-validation | 2025 | 53 | [Bridging the Gap Between Ideal and Real-World Evaluation: Benchmarking AI-Generated Image Detection in Challenging Scenarios](https://openalex.org/W4417071442) |  |  |
| field-validation | field-validation | 2024 | 21 | [Finding AI-Generated Faces in the Wild](https://openalex.org/W4402916453) |  |  |
| field-validation | field-validation | 2024 | 34 | [Cross-Modal Artifact Mining for Generalizable Deepfake Detection in the Wild](https://openalex.org/W7219757990) |  |  |
| transfer | transfer | 2024 | 20 | [Semi-Supervised Deep Domain Adaptation for Deepfake Detection](https://openalex.org/W4394842464) |  |  |
| transfer | transfer | 2024 | 5 | [Boosting Deepfake Feature Extractors Using Unsupervised Domain Adaptation](https://openalex.org/W4400975048) |  |  |
| transfer | transfer | 2024 | 9 | [Reliable Out-of-Distribution Recognition of Synthetic Images](https://openalex.org/W4396546542) |  |  |
| representative | all | 2024 | 757 | [Rethinking the Up-Sampling Operations in CNN-Based Generative Network for Generalizable Deepfake Detection](https://openalex.org/W4402716164) |  | – |
| representative | all | 2024 | 608 | [Frequency-Aware Deepfake Detection: Improving Generalizability through Frequency Space Domain Learning](https://openalex.org/W4393154086) |  | – |
| representative | reproducibility | 2024 | 466 | [CIFAKE: Image Classification and Explainable Identification of AI-Generated Synthetic Images](https://openalex.org/W4391019749) |  | – |
| representative | reproducibility | 2024 | 426 | [Forgery-aware Adaptive Transformer for Generalizable Synthetic Image Detection](https://openalex.org/W4402753859) |  | – |
| representative | reproducibility | 2024 | 413 | [Transcending Forgery Specificity with Latent Space Augmentation for Generalizable Deepfake Detection](https://openalex.org/W4402716253) |  | – |

## T14098 Energy Efficiency in Computing (Hardware and Architecture), 938 eligible papers

Lens papers: field-validation: 0 used of 1 matches; reproducibility: 0 used of 1 matches; transfer: 0 used of 0 matches

| chosen as | in the briefs | year | cited | title | topic ok | lens ok |
|---|---|---|---|---|---|---|
| representative | all | 2025 | 175 | [Power Stabilization for AI Training Datacenters](https://openalex.org/W4416050543) |  | – |
| representative | all | 2024 | 174 | [Towards Greener LLMs: Bringing Energy-Efficiency to the Forefront of LLM Inference](https://openalex.org/W4393399908) |  | – |
| representative | all | 2025 | 162 | [MLPerf Power: Benchmarking the Energy Efficiency of Machine Learning Systems from μWatts to MWatts for Sustainable AI](https://openalex.org/W4409248825) |  | – |
| representative | all | 2025 | 129 | [Hierarchical Reinforcement Learning for Energy-Efficient API Traffic Optimization in Large-Scale Advertising Systems](https://openalex.org/W4413155243) |  | – |
| representative | all | 2024 | 105 | [Offline Energy-Optimal LLM Serving: Workload-Based Energy Models for LLM Inference on Heterogeneous Systems](https://openalex.org/W4409537475) |  | – |

## T10653 Robot Manipulation and Learning (Control and Systems Engineering), 16502 eligible papers

Lens papers: field-validation: 3 used of 182 matches; reproducibility: 1 used of 44 matches; transfer: 3 used of 154 matches

| chosen as | in the briefs | year | cited | title | topic ok | lens ok |
|---|---|---|---|---|---|---|
| field-validation | field-validation | 2026 | 199 | [MolmoAct2: Action Reasoning Models for Real-world Deployment](https://openalex.org/W7160304585) |  |  |
| field-validation | field-validation | 2024 | 1070 | [Universal Manipulation Interface: In-The-Wild Robot Teaching Without In-The-Wild Robots](https://openalex.org/W4402354127) |  |  |
| field-validation | field-validation | 2026 | 13 | [ManipArena: Comprehensive Real-world Evaluation of Reasoning-Oriented Generalist Robot Manipulation](https://openalex.org/W7147028917) |  |  |
| reproducibility | reproducibility | 2024 | 27 | [GelSlim 4.0: Focusing on Touch and Reproducibility](https://openalex.org/W4403813939) |  |  |
| transfer | transfer | 2024 | 14 | [Deep Domain Adaptation Regression for Force Calibration of Optical Tactile Sensors](https://openalex.org/W4405786423) |  |  |
| transfer | transfer | 2024 | 29 | [Human-Robot handover task intention recognition framework by fusing human digital twin and deep domain adaptation](https://openalex.org/W4392594117) |  |  |
| transfer | transfer | 2024 | 14 | [SD-Net: Symmetric-Aware Keypoint Prediction and Domain Adaptation for 6D Pose Estimation In Bin-picking Scenarios](https://openalex.org/W4405784927) |  |  |
| representative | all | 2025 | 6129 | [OpenVLA: An Open-Source Vision-Language-Action Model](https://openalex.org/W4399695759) |  | – |
| representative | all | 2025 | 4832 | [π₀: A Vision-Language-Action Flow Model for General Robot Control](https://openalex.org/W4414079054) |  | – |
| representative | reproducibility | 2025 | 3171 | [$π_{0.5}$: a Vision-Language-Action Model with Open-World Generalization](https://openalex.org/W4414674749) |  | – |
| representative | reproducibility | 2024 | 3001 | [Octo: An Open-Source Generalist Robot Policy](https://openalex.org/W4402353985) |  | – |

## T12000 Systems Engineering Methodologies and Applications (Control and Systems Engineering), 3277 eligible papers

Lens papers: field-validation: 0 used of 0 matches; reproducibility: 0 used of 2 matches; transfer: 0 used of 1 matches

| chosen as | in the briefs | year | cited | title | topic ok | lens ok |
|---|---|---|---|---|---|---|
| representative | all | 2026 | 95 | [Constraint-Bearing Composability](https://openalex.org/W7171429010) |  | – |
| representative | all | 2025 | 49 | [MBSE 2.0: Toward More Integrated, Comprehensive, and Intelligent MBSE](https://openalex.org/W4412450541) |  | – |
| representative | all | 2024 | 49 | [Large language models in complex system design](https://openalex.org/W4396956120) |  | – |
| representative | all | 2024 | 46 | [Leveraging Large Language Models for Direct Interaction with SysML v2](https://openalex.org/W4402330718) |  | – |
| representative | all | 2025 | 43 | [Assessment of large language models for use in generative design of model based spacecraft system architectures](https://openalex.org/W4406891107) |  | – |

## T12205 Time Series Analysis and Forecasting (Signal Processing), 6377 eligible papers

Lens papers: field-validation: 0 used of 8 matches; reproducibility: 0 used of 14 matches; transfer: 3 used of 36 matches

| chosen as | in the briefs | year | cited | title | topic ok | lens ok |
|---|---|---|---|---|---|---|
| transfer | transfer | 2024 | 50 | [Time-Series Forecasting for Out-of-Distribution Generalization Using Invariant Learning](https://openalex.org/W4399695668) |  |  |
| transfer | transfer | 2025 | 15 | [Conformal prediction for out-of-distribution time-series classification](https://openalex.org/W4411679854) |  |  |
| transfer | transfer | 2024 | 11 | [Orthogonality Matters: Invariant Time Series Representation for Out-of-distribution Classification](https://openalex.org/W4401863343) |  |  |
| representative | all | 2024 | 4355 | [iTransformer: Inverted Transformers Are Effective for Time Series Forecasting](https://openalex.org/W4387561305) |  | – |
| representative | all | 2024 | 2345 | [Chronos: Learning the Language of Time Series](https://openalex.org/W4392781393) |  | – |
| representative | field-validation, reproducibility | 2024 | 1993 | [TimeMixer: Decomposable Multiscale Mixing for Time Series Forecasting](https://openalex.org/W4398836644) |  | – |
| representative | field-validation, reproducibility | 2024 | 1468 | [A decoder-only foundation model for time-series forecasting](https://openalex.org/W4387796530) |  | – |
| representative | field-validation, reproducibility | 2024 | 1279 | [Unified Training of Universal Time Series Forecasting Transformers](https://openalex.org/W4391591184) |  | – |

## T11424 Security and Verification in Computing (Hardware and Architecture), 6301 eligible papers

Lens papers: field-validation: 2 used of 12 matches; reproducibility: 0 used of 10 matches; transfer: 0 used of 1 matches

| chosen as | in the briefs | year | cited | title | topic ok | lens ok |
|---|---|---|---|---|---|---|
| field-validation | field-validation | 2026 | 169 | [Agent Skills in the Wild: An Empirical Study of Security Vulnerabilities at Scale](https://openalex.org/W7124446840) |  |  |
| field-validation | field-validation | 2026 | 138 | ["Do Not Mention This to the User": Detecting and Understanding Malicious Agent Skills in the Wild](https://openalex.org/W7128403224) |  |  |
| representative | all | 2025 | 616 | [Progent: Securing AI Agents with Privilege Control](https://openalex.org/W4416541023) |  | – |
| representative | all | 2025 | 452 | [Securing AI Agents with Information-Flow Control](https://openalex.org/W4416712242) |  | – |
| representative | all | 2025 | 306 | [IsolateGPT: An Execution Isolation Architecture for LLM-Based Systems](https://openalex.org/W4408749928) |  | – |
| representative | reproducibility, transfer | 2024 | 283 | [Pitfalls in Machine Learning for Computer Security](https://openalex.org/W4403760382) |  | – |
| representative | reproducibility, transfer | 2024 | 214 | [Intel TDX Demystified: A Top-Down Approach](https://openalex.org/W4392806465) |  | – |

## T10719 3D Shape Modeling and Analysis (Computer Graphics and Computer-Aided Design), 15933 eligible papers

Lens papers: field-validation: 3 used of 168 matches; reproducibility: 1 used of 14 matches; transfer: 2 used of 72 matches

| chosen as | in the briefs | year | cited | title | topic ok | lens ok |
|---|---|---|---|---|---|---|
| field-validation | field-validation | 2024 | 288 | [WildGaussians: 3D Gaussian Splatting In the Wild](https://openalex.org/W4415798784) |  |  |
| field-validation | field-validation | 2025 | 35 | [LumiGauss: Relightable Gaussian Splatting in the Wild](https://openalex.org/W4409263906) |  |  |
| field-validation | field-validation | 2026 | 86 | [NeoVerse: Enhancing 4D World Model with in-the-wild Monocular Videos](https://openalex.org/W7118344309) |  |  |
| reproducibility | reproducibility | 2025 | 40 | [NerfBaselines: Consistent and Reproducible Evaluation of Novel View Synthesis Methods](https://openalex.org/W4400064884) |  |  |
| transfer | transfer | 2024 | 6 | [InvariantOODG: Learning Invariant Features of Point Clouds for Out-of-Distribution Generalization](https://openalex.org/W4392904439) |  |  |
| transfer | transfer | 2025 | 11 | [MetaGS: A Meta-Learned Gaussian-Phong Model for Out-of-Distribution 3D Scene Relighting](https://openalex.org/W7197007070) |  |  |
| representative | all | 2024 | 2260 | [4D Gaussian Splatting for Real-Time Dynamic Scene Rendering](https://openalex.org/W4402727915) |  | – |
| representative | all | 2024 | 2251 | [2D Gaussian Splatting for Geometrically Accurate Radiance Fields](https://openalex.org/W4393248012) |  | – |
| representative | reproducibility, transfer | 2024 | 1841 | [Point Transformer V3: Simpler, Faster, Stronger](https://openalex.org/W4402667891) |  | – |
| representative | reproducibility | 2024 | 1535 | [Mip-Splatting: Alias-Free 3D Gaussian Splatting](https://openalex.org/W4402715988) |  | – |

## T10743 Software Testing and Debugging Techniques (Software), 10652 eligible papers

Lens papers: field-validation: 3 used of 19 matches; reproducibility: 3 used of 28 matches; transfer: 2 used of 14 matches

| chosen as | in the briefs | year | cited | title | topic ok | lens ok |
|---|---|---|---|---|---|---|
| field-validation | field-validation | 2024 | 27 | [An Empirical Study of Testing Machine Learning in the Wild](https://openalex.org/W4400934506) |  |  |
| field-validation | field-validation | 2025 | 11 | [AI Agents for Web Testing: A Case Study in the Wild](https://openalex.org/W4413722707) |  |  |
| field-validation | field-validation | 2024 | 18 | [Equivalent Mutants in the Wild: Identifying and Efficiently Suppressing Equivalent Mutants for Java Programs](https://openalex.org/W4402442632) |  |  |
| reproducibility | reproducibility | 2024 | 11 | [Policy Testing with MDPFuzz (Replicability Study)](https://openalex.org/W4402442769) |  |  |
| reproducibility | reproducibility | 2026 | 12 | [Do Coverage and Mutation Scores of LLM-Generated Test Suites Correlate with Their Effectiveness? (Replicability Study)](https://openalex.org/W7171561727) |  |  |
| reproducibility | reproducibility | 2024 | 8 | [MorphQ++: A Reproducibility Study of Metamorphic Testing on Quantum Compilers](https://openalex.org/W4403646875) |  |  |
| transfer | transfer | 2024 | 79 | [Domain Adaptation for Code Model-Based Unit Test Case Generation](https://openalex.org/W4402457261) |  |  |
| transfer | transfer | 2026 | 31 | [Out of Distribution, Out of Luck: How Well Can LLMs Trained on Vulnerability Datasets Detect Top 25 CWE Weaknesses?](https://openalex.org/W7124432892) |  |  |
| representative | all | 2025 | 1040 | [UI-TARS: Pioneering Automated GUI Interaction with Native Agents](https://openalex.org/W4406755521) |  | – |
| representative | all | 2025 | 748 | [RepairAgent: An Autonomous, LLM-Based Agent for Program Repair](https://openalex.org/W4411551762) |  | – |
| representative | transfer | 2024 | 622 | [Automated Program Repair via Conversation: Fixing 162 out of 337 Bugs for $0.42 Each using ChatGPT](https://openalex.org/W4402457546) |  | – |

Briefs: 60; with 5 papers: 60; lens papers to grade: 64; briefs without a lens paper: 34
