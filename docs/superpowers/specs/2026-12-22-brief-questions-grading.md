# Phiếu chấm câu hỏi nghiên cứu (v3 và v4)

Hai người chấm độc lập, ghi 1 hoặc 0. Câu của hai bản prompt được trộn lẫn; **chấm xong mới mở** `2026-12-22-brief-questions-grading.key.json`.

- **faithful:** phương pháp, dữ liệu, bối cảnh trong câu hỏi đúng với bài được dẫn (cột cites).
- **not answered:** bài được dẫn chưa trả lời sẵn câu hỏi này.

## T10028 Topic Modeling (field-validation)

- P1 (field-validation): [AKEW: Assessing Knowledge Editing in the Wild](https://openalex.org/W4404783234), 2024
- P2 (field-validation): [NaturalReasoning: Reasoning in the Wild with 2.8M Challenging Questions](https://openalex.org/W4407760043), 2025
- P3 (field-validation): [WildBench: Benchmarking LLMs with Challenging Tasks from Real Users in the Wild](https://openalex.org/W4399511950), 2025
- P4: [The Llama 3 Herd of Models](https://openalex.org/W4401306886), 2024
- P5: [DeepSeek-R1 incentivizes reasoning in LLMs through reinforcement learning](https://openalex.org/W4414281281), 2025

| id | question | cites | faithful | not answered |
|---|---|---|---|---|
| T10028-1 | Việc áp dụng các kỹ thuật chỉnh sửa tri thức dựa trên văn bản phi cấu trúc trong môi trường thực tế làm thay đổi kết quả phân loại chủ đề của mô hình như thế nào? | P1 |  |  |
| T10028-2 | Khi sử dụng các mô hình ngôn ngữ lớn để trích xuất chủ đề từ các cuộc hội thoại thực tế của người dùng, độ chính xác của WB-Score thay đổi như thế nào so với các tập dữ liệu chuẩn hóa? | P3 |  |  |
| T10028-3 | Kết quả của các phương pháp mô hình hóa chủ đề không giám sát thay đổi ra sao khi được đánh giá bằng các câu hỏi suy luận thực tế từ NaturalReasoning thay vì các tập dữ liệu học thuật? | P2 |  |  |
| T10028-4 | Khi áp dụng mô hình hóa chủ đề (topic modeling) trên dữ liệu hội thoại thực tế từ người dùng như trong WildBench thay vì các tập dữ liệu tĩnh, độ chính xác của các chủ đề được trích xuất thay đổi như thế nào? | P3 |  |  |
| T10028-5 | Việc sử dụng các văn bản không cấu trúc từ thực tế để cập nhật tri thức trong mô hình hóa chủ đề ảnh hưởng thế nào đến tính ổn định của các chủ đề so với việc sử dụng các bộ ba thực thể (triplets) được tinh chỉnh? | P1 |  |  |

## T10927 Access Control and Trust (reproducibility)

- P1: [Cedar: A New Language for Expressive, Fast, Safe, and Analyzable Authorization](https://openalex.org/W4396242236), 2024
- P2: [Authenticated Delegation and Authorized AI Agents](https://openalex.org/W4406549441), 2025
- P3: [Contextual Agent Security: A Policy for Every Purpose](https://openalex.org/W4411091733), 2025
- P4: [Zero-trust based dynamic access control for cloud computing](https://openalex.org/W4407597461), 2025
- P5: [Trustworthy AI: Securing Sensitive Data in Large Language Models](https://openalex.org/W4405107520), 2024

| id | question | cites | faithful | not answered |
|---|---|---|---|---|
| T10927-1 | Khi áp dụng cùng tập dữ liệu chính sách mẫu, liệu các nhóm độc lập có thể tái lập kết quả đánh giá hiệu năng của ngôn ngữ chính sách Cedar so với OpenFGA và Rego không? | P1 |  |  |
| T10927-2 | Khi sử dụng mô hình Lean để kiểm chứng các thuộc tính của ngôn ngữ Cedar, liệu các nhóm nghiên cứu độc lập có tái lập được kết quả phân tích chính xác cho cùng một tập hợp chính sách ủy quyền hay không? | P1 |  |  |
| T10927-3 | Trong bối cảnh các mô hình ngôn ngữ lớn, liệu các cơ chế kiểm soát đầu ra thích ứng dựa trên phân loại độ nhạy thông tin có thể tái lập được cùng mức độ bảo mật dữ liệu khi thay đổi tập dữ liệu huấn luyện không? | P5 |  |  |
| T10927-4 | Liệu việc áp dụng thuật toán Deep Q-Network để cập nhật ngưỡng tin cậy trong mô hình DR-TBAC có tạo ra kết quả kiểm soát truy cập nhất quán khi chạy trên các tập dữ liệu lưu lượng mạng đám mây khác nhau không? | P4 |  |  |
| T10927-5 | Kết quả hiệu năng của thuật toán Deep Q-Network (DQN) trong việc cập nhật ngưỡng tin cậy của mô hình DR-TBAC có thể được tái lập khi sử dụng cùng tập dữ liệu mô phỏng môi trường điện toán đám mây không? | P4 |  |  |

## T11714 Multimodal Machine Learning Applications (transfer)

- P1 (transfer): [On the Out-Of-Distribution Generalization of Large Multimodal Models](https://openalex.org/W4413145849), 2025
- P2 (transfer): [Domain Adaptation of VLM for Soccer Video Understanding](https://openalex.org/W4414197608), 2025
- P3 (transfer): [Benchmarking Out-of-Distribution Detection in Visual Question Answering](https://openalex.org/W4394597438), 2024
- P4: [Improved Baselines with Visual Instruction Tuning](https://openalex.org/W4402727764), 2024
- P5: [Qwen2-VL: Enhancing Vision-Language Model's Perception of the World at Any Resolution](https://openalex.org/W4403853618), 2024

| id | question | cites | faithful | not answered |
|---|---|---|---|---|
| T11714-1 | Hiệu quả của việc tinh chỉnh theo lộ trình (curriculum learning) đối với các mô hình ngôn ngữ thị giác (VLM) khi chuyển từ dữ liệu video bóng đá sang các môn thể thao đồng đội khác là gì? | P2 |  |  |
| T11714-2 | Hiệu quả của việc học trong ngữ cảnh (in-context learning) trong việc cải thiện khả năng tổng quát hóa của các mô hình đa phương thức lớn (LMM) khi đối mặt với các thay đổi phân phối (distribution shifts) là gì? | P1 |  |  |
| T11714-3 | Khả năng chuyển đổi của các mô hình ngôn ngữ thị giác (VLM) từ dữ liệu huấn luyện tổng quát sang lĩnh vực video bóng đá cụ thể thay đổi như thế nào khi áp dụng phương pháp học theo chương trình (curriculum learning)? | P2 |  |  |
| T11714-4 | Khả năng tổng quát hóa của các mô hình đa phương thức lớn (LMM) khi chuyển từ tập dữ liệu hình ảnh y tế sang tập dữ liệu hình ảnh phân tử là như thế nào? | P1 |  |  |
| T11714-5 | Các phương pháp phát hiện mẫu ngoài phân phối (OOD) dựa trên tạo câu hỏi từ hình ảnh có hiệu quả thế nào khi áp dụng vào các tập dữ liệu VQA có sự thay đổi nhỏ về phân phối hình ảnh? | P3 |  |  |

## T11937 Research Data Management Practices (field-validation)

- P1: [Database Resources of the National Genomics Data Center, China National Center for Bioinformation in 2025](https://openalex.org/W4404252677), 2024
- P2: [The GSA Family in 2025: A Broadened Sharing Platform for Multi-omics and Multimodal Data](https://openalex.org/W4413680442), 2025
- P3: [COCONUT 2.0: a comprehensive overhaul and curation of the collection of open natural products database](https://openalex.org/W4404707456), 2024
- P4: [The IPD-IMGT/HLA database: recent developments in sequence submission](https://openalex.org/W4416308727), 2025
- P5: [Croissant: A Metadata Format for ML-Ready Datasets](https://openalex.org/W4393336166), 2024

| id | question | cites | faithful | not answered |
|---|---|---|---|---|
| T11937-1 | Việc áp dụng định dạng metadata Croissant trong các kho lưu trữ dữ liệu thực tế giúp giảm bao nhiêu thời gian chuẩn bị dữ liệu cho các mô hình học máy so với phương pháp thủ công? | P5 |  |  |
| T11937-2 | Khi áp dụng quy trình kiểm soát chất lượng dữ liệu mới trong hệ thống lưu trữ như GSA, hiệu quả phát hiện lỗi thực tế tại hiện trường thay đổi thế nào so với các kịch bản kiểm thử giả lập? | P2 |  |  |
| T11937-3 | Việc chuyển đổi từ quy trình nộp dữ liệu truyền thống sang công cụ nộp dữ liệu tự động qua API tại IPD-IMGT/HLA ảnh hưởng thế nào đến độ chính xác của metadata khi triển khai thực tế? | P4 |  |  |
| T11937-4 | Khi áp dụng công cụ nộp dữ liệu HLA mới trong thực tế, tỷ lệ lỗi dữ liệu đầu vào thay đổi như thế nào so với các quy trình kiểm soát dữ liệu thủ công trước đây? | P4 |  |  |
| T11937-5 | Tỷ lệ đóng góp dữ liệu từ cộng đồng thông qua tính năng curation mới trong COCONUT 2.0 tại môi trường thực tế khác biệt thế nào so với các dữ liệu được thu thập bởi chuyên gia? | P3 |  |  |

## T11986 Scientific Computing and Data Management (reproducibility)

- P1 (reproducibility): [A framework for evaluating reproducibility and replicability in economics](https://openalex.org/W4400190764), 2024
- P2 (reproducibility): [A Brief Glossary of Terms about Repeatability: Replicability, Robustness, and Reproducibility](https://openalex.org/W4416928836), 2025
- P3 (reproducibility): [Perceived problems, causes, and solutions of finance research reproducibility and replicability: A pre-registered report](https://openalex.org/W4403524754), 2024
- P4: [The EMBL-EBI Job Dispatcher sequence analysis tools framework in 2024](https://openalex.org/W4394694796), 2024
- P5: [The Galaxy platform for accessible, reproducible, and collaborative data analyses: 2024 update](https://openalex.org/W4398182689), 2024

| id | question | cites | faithful | not answered |
|---|---|---|---|---|
| T11986-1 | Trong môi trường Galaxy, việc chia sẻ các quy trình phân tích (workflows) có làm giảm sự sai lệch kết quả do khác biệt về cấu hình phần cứng GPGPU không? | P1, P5 |  |  |
| T11986-2 | Các chỉ số đo lường tính tái lập đề xuất trong “A framework for evaluating reproducibility and replicability in…” có thể áp dụng để đánh giá độ tin cậy của các quy trình phân tích dữ liệu trên nền tảng Galaxy không? | P1, P5 |  |  |
| T11986-3 | Khi sử dụng các công cụ phân tích trình tự trong khung làm việc EMBL-EBI Job Dispatcher, việc giữ nguyên phiên bản dữ liệu đầu vào và tham số thuật toán có đảm bảo tính tái lập kết quả đầu ra trên các phiên bản API khác nhau không? | P1, P4 |  |  |
| T11986-4 | Mức độ tái lập tính toán của các công cụ phân tích trình tự trong khung EMBL-EBI Job Dispatcher có bị ảnh hưởng bởi sự khác biệt trong phiên bản dữ liệu đầu vào khi truy cập qua API RESTful không? | P1, P4 |  |  |
| T11986-5 | Khi áp dụng khung đánh giá tái lập tính toán (computational reproducibility) vào các quy trình phân tích chuỗi trên nền tảng Galaxy, liệu các kết quả đầu ra có nhất quán khi thay đổi cấu hình phần cứng GPGPU không? | P1, P5 |  |  |

## T12002 Computability, Logic, AI Algorithms (transfer)

- P1: [From Entropy to Epiplexity: Rethinking Information for Computationally Bounded Intelligence](https://openalex.org/W7118612177), 2026
- P2: [Language Generation in the Limit](https://openalex.org/W4415797308), 2024
- P3: [How Powerful are Decoder-Only Transformer Neural Models?](https://openalex.org/W4402352920), 2024
- P4: [Axiomatic Emergence AC; The Physical Origin of Mathematical Structures from Information and Computation](https://openalex.org/W7126093040), 2026
- P5: [Axiomatic Emergence AD; Why Does Mathematics Work? The Physical Foundation of Information, Computability, and Description Boundaries](https://openalex.org/W7126180343), 2026

| id | question | cites | faithful | not answered |
|---|---|---|---|---|
| T12002-1 | Tính đầy đủ Turing của các mô hình Transformer giải mã (decoder-only) có bị ảnh hưởng khi chuyển từ dữ liệu văn bản sang các cấu trúc dữ liệu mô phỏng hệ thống thông tin bảo toàn không? | P3, P4 |  |  |
| T12002-2 | Liệu thước đo 'epiplexity' dùng để đánh giá nội dung thông tin có thể chuyển đổi và duy trì tính nhất quán khi áp dụng trên các tập dữ liệu mô phỏng hệ thống động lực hỗn loạn so với dữ liệu ngôn ngữ tự nhiên không? | P1 |  |  |
| T12002-3 | Khả năng chuyển đổi của các mô hình Transformer giải mã (decoder-only) trong việc thực hiện các tác vụ Turing-complete có duy trì được hiệu suất khi áp dụng trên các tập dữ liệu ngôn ngữ tự nhiên khác với tập dữ liệu huấn luyện gốc không? | P3 |  |  |
| T12002-4 | Việc đo lường giá trị thông tin thông qua khái niệm 'epiplexity' có đạt kết quả nhất quán khi chuyển từ dữ liệu tạo bởi máy phát số ngẫu nhiên sang dữ liệu từ các hệ thống có 'độ xoắn thông tin' (information torsion) cao không? | P1, P5 |  |  |
| T12002-5 | Liệu khả năng tạo ngôn ngữ trong giới hạn (language generation in the limit) của các tác nhân tính toán có thể được duy trì khi chuyển từ tập hợp ngôn ngữ đếm được sang các tập hợp ngôn ngữ dựa trên cấu trúc hình học của hệ thống động lực không? | P2, P4 |  |  |

## T14414 Artificial Intelligence in Education (field-validation)

- P1 (field-validation): [AI in the wild: How students are using generative AI in their learning](https://openalex.org/W4394870582), 2024
- P2 (field-validation): [Assessing the Quality of AI-Generated Exams: A Large-Scale Field Study](https://openalex.org/W7139043635), 2026
- P3 (field-validation): [Do Students Rely on AI? Analysis of Student-ChatGPT Conversations from a Field Study](https://openalex.org/W4415195223), 2025
- P4: [Embracing the future of Artificial Intelligence in the classroom: the relevance of AI literacy, prompt engineering, and critical thinking in modern education](https://openalex.org/W4392773210), 2024
- P5: [Your Brain on ChatGPT: Accumulation of Cognitive Debt when Using an AI Assistant for Essay Writing Task](https://openalex.org/W4417258000), 2025

| id | question | cites | faithful | not answered |
|---|---|---|---|---|
| T14414-1 | Khi áp dụng chiến lược tinh chỉnh lặp lại để tạo câu hỏi kiểm tra, độ chính xác của mô hình theo lý thuyết phản hồi câu hỏi (IRT) thay đổi thế nào khi chuyển từ môi trường thí nghiệm sang 91 lớp học thực tế? | P2 |  |  |
| T14414-2 | Các chỉ số kết nối não bộ (EEG) khi viết luận với hỗ trợ của AI thay đổi ra sao khi chuyển từ môi trường phòng thí nghiệm sang môi trường làm bài tập về nhà không kiểm soát? | P5 |  |  |
| T14414-3 | Mức độ tin cậy của sinh viên vào AI khi làm bài kiểm tra trong điều kiện thực tế (field study) khác biệt ra sao so với các hành vi tương tác trong môi trường thí nghiệm có kiểm soát? | P3, P5 |  |  |
| T14414-4 | Khi sử dụng mô hình ngôn ngữ lớn để tạo đề thi, chất lượng tâm trắc học (psychometric quality) đo bằng lý thuyết phản hồi câu hỏi (IRT) thay đổi thế nào khi chuyển từ môi trường thử nghiệm sang triển khai thực tế tại các lớp học đại học? | P2 |  |  |
| T14414-5 | Mức độ tin tưởng vào AI (AI reliance) của sinh viên khi làm bài kiểm tra trong môi trường lớp học thực tế khác biệt thế nào so với các kịch bản thí nghiệm có kiểm soát về độ khó của câu hỏi? | P3 |  |  |

## T14098 Energy Efficiency in Computing (reproducibility)

- P1: [Power Stabilization for AI Training Datacenters](https://openalex.org/W4416050543), 2025
- P2: [Towards Greener LLMs: Bringing Energy-Efficiency to the Forefront of LLM Inference](https://openalex.org/W4393399908), 2024
- P3: [MLPerf Power: Benchmarking the Energy Efficiency of Machine Learning Systems from μWatts to MWatts for Sustainable AI](https://openalex.org/W4409248825), 2025
- P4: [Hierarchical Reinforcement Learning for Energy-Efficient API Traffic Optimization in Large-Scale Advertising Systems](https://openalex.org/W4413155243), 2025
- P5: [Offline Energy-Optimal LLM Serving: Workload-Based Energy Models for LLM Inference on Heterogeneous Systems](https://openalex.org/W4409537475), 2024

| id | question | cites | faithful | not answered |
|---|---|---|---|---|
| T14098-1 | Các kết quả về sự đánh đổi giữa độ trễ, thông lượng và năng lượng trong suy luận LLM có thể tái lập được khi thay đổi các cấu hình điều khiển (knobs) trên các dòng GPU khác nhau không? | P2 |  |  |
| T14098-2 | Liệu các mô hình dự báo tiêu thụ năng lượng cho suy luận LLM trên hệ thống GPU-CPU không đồng nhất có thể tái lập kết quả R2 > 0.96 khi triển khai trên các kiến trúc phần cứng khác với cùng tập dữ liệu đầu vào không? | P5 |  |  |
| T14098-3 | Liệu các mô hình năng lượng phụ thuộc vào khối lượng công việc cho suy luận LLM trên hệ thống GPU-CPU không đồng nhất có thể tái lập được kết quả với độ chính xác R2 > 0.96 khi thay đổi tập dữ liệu đầu vào không? | P5 |  |  |
| T14098-4 | Khi áp dụng bộ chuẩn MLPerf Power trên các hệ thống trung tâm dữ liệu quy mô lớn, liệu các phép đo hiệu suất năng lượng có thể tái lập được giữa các cấu hình phần cứng khác nhau hay không? | P3 |  |  |

## T10653 Robot Manipulation and Learning (transfer)

- P1 (transfer): [Deep Domain Adaptation Regression for Force Calibration of Optical Tactile Sensors](https://openalex.org/W4405786423), 2024
- P2 (transfer): [Human-Robot handover task intention recognition framework by fusing human digital twin and deep domain adaptation](https://openalex.org/W4392594117), 2024
- P3 (transfer): [SD-Net: Symmetric-Aware Keypoint Prediction and Domain Adaptation for 6D Pose Estimation In Bin-picking Scenarios](https://openalex.org/W4405784927), 2024
- P4: [OpenVLA: An Open-Source Vision-Language-Action Model](https://openalex.org/W4399695759), 2025
- P5: [π₀: A Vision-Language-Action Flow Model for General Robot Control](https://openalex.org/W4414079054), 2025

| id | question | cites | faithful | not answered |
|---|---|---|---|---|
| T10653-1 | Việc áp dụng mô hình Vision-Language-Action (VLA) mã nguồn mở có thể duy trì tỷ lệ thành công bao nhiêu khi chuyển đổi từ các bộ dữ liệu trình diễn robot thực tế sang các môi trường thao tác mới? | P4, P5 |  |  |
| T10653-2 | Khả năng nhận diện ý định bàn giao vật thể của mô hình BiLSTM-ST-GCN thay đổi ra sao khi chuyển đổi dữ liệu huấn luyện giữa các đối tượng người vận hành khác nhau trong cùng một hệ thống robot cộng tác? | P2 |  |  |
| T10653-3 | Việc áp dụng khung huấn luyện giáo viên-học sinh (student-teacher) để thích nghi miền trong ước tính tư thế 6D cho các vật thể đối xứng đạt kết quả thế nào khi chuyển từ dữ liệu mô phỏng sang dữ liệu thực tế có độ nhiễu cao? | P3 |  |  |
| T10653-4 | Phương pháp thích nghi miền sâu (deep domain adaptation) trong việc hiệu chuẩn cảm biến xúc giác quang học đạt hiệu quả như thế nào khi chuyển đổi giữa các điều kiện chiếu sáng khác nhau? | P1 |  |  |
| T10653-5 | Phương pháp hiệu chỉnh lực dựa trên thích nghi miền (domain adaptation) của cảm biến xúc giác quang học đạt hiệu suất thế nào khi chuyển từ điều kiện chiếu sáng phòng thí nghiệm sang môi trường công nghiệp có nhiễu sáng thay đổi? | P1 |  |  |

## T12205 Time Series Analysis and Forecasting (field-validation)

- P1: [iTransformer: Inverted Transformers Are Effective for Time Series Forecasting](https://openalex.org/W4387561305), 2024
- P2: [Chronos: Learning the Language of Time Series](https://openalex.org/W4392781393), 2024
- P3: [TimeMixer: Decomposable Multiscale Mixing for Time Series Forecasting](https://openalex.org/W4398836644), 2024
- P4: [A decoder-only foundation model for time-series forecasting](https://openalex.org/W4387796530), 2024
- P5: [Unified Training of Universal Time Series Forecasting Transformers](https://openalex.org/W4391591184), 2024

| id | question | cites | faithful | not answered |
|---|---|---|---|---|
| T12205-1 | Khi áp dụng mô hình dự báo dựa trên ngôn ngữ (Chronos) vào dữ liệu lưu lượng giao thông thực tế, độ chính xác zero-shot thay đổi như thế nào so với kết quả trên tập dữ liệu chuẩn hóa trong môi trường thí nghiệm? | P2 |  |  |
| T12205-2 | Hiệu quả của kiến trúc TimeMixer trong việc xử lý các biến đổi đa quy mô thay đổi ra sao khi chuyển từ dữ liệu thời tiết chuẩn sang dữ liệu quan trắc thời tiết thực tế tại trạm? | P3 |  |  |
| T12205-3 | Hiệu quả của kiến trúc TimeMixer trong việc tách biệt các thành phần xu hướng và mùa vụ thay đổi ra sao khi chuyển từ dữ liệu thời tiết giả lập sang dữ liệu quan trắc thực tế tại các trạm khí tượng? | P3 |  |  |
| T12205-4 | Độ chính xác dự báo zero-shot của mô hình Chronos trên dữ liệu cảm biến công nghiệp thực tế thay đổi như thế nào so với kết quả trên tập dữ liệu công khai trong bài báo gốc? | P2 |  |  |
| T12205-5 | Khi áp dụng mô hình iTransformer cho dự báo lưu lượng giao thông thực tế, độ chính xác của mô hình thay đổi ra sao so với kết quả trên các tập dữ liệu chuẩn như ETT hay Weather? | P1 |  |  |

