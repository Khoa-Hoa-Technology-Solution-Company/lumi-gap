# Kịch bản thuyết trình bảo vệ LumiGap

Deck: `LumiGap_Defence_Gap_Evidence.pptx` (51 slide). Kịch bản này cũng đã được nạp vào speaker notes của từng slide, nên khi trình chiếu bằng Presenter View, người nói sẽ thấy đúng đoạn của mình.

Người nói ở từng slide chỉ là gợi ý; nhóm có thể đổi. Thời lượng tính cho phần trình bày chính (slide 1 đến 34), chưa tính Q&A.

## Tổng quan thời gian

| Phần | Slide | Thời lượng | Tổng theo kịch bản |
|---|---|---|---|
| Phần 1. Bối cảnh, giải pháp và thiết kế | 1–9 | khoảng 6 phút | 6:05 |
| Phần 2. Cơ sở khoa học cho cách LumiGap tìm research gap | 10–17 | khoảng 8 phút | 7:45 |
| Phần 3. Demo bốn workflow | 18–30 | khoảng 9 phút | 9:40 |
| Phần 4. Kết quả và kết thúc | 31–34 | khoảng 2 phút | 2:00 |
| Phần 5. Slide backup: chỉ mở khi hội đồng hỏi | 35–51 | dùng khi cần | — |
| **Tổng** | 1–34 | | **25:30** |

## Ba thông điệp phải đọng lại

1. AI đề xuất, bằng chứng quyết định, con người chịu trách nhiệm.
2. Không tìm thấy không có nghĩa là không tồn tại: LumiGap luôn tìm ngoài corpus và từ chối kết luận khi thiếu thông tin.
3. Mọi con số về gap đều đến từ hai bài báo đã được chấp nhận hoặc từ code có unit test; RQ-1 chưa chạy và nhóm không claim số nào.

## Cách nói để không bị bắt lỗi

| Không nên nói | Nói thay bằng |
|---|---|
| "AI tìm ra research gap." | "AI đề xuất ứng viên; bằng chứng quyết định gap." |
| "Hệ thống chứng minh gap này là mới." | "Đến ngày kiểm tra, chưa tìm thấy bài nào trả lời, với cận sai số B." |
| "80% gap do AI đưa ra là sai." | "Trong case study 5 ứng viên của ESV-Gap, 4 ứng viên bị chặn." |
| "Xác suất gap còn mở là 0,7." | "Gap được xếp hạng cao; kết luận do closure check đưa ra." |
| "RQ-1 cho thấy precision tăng." | "RQ-1 chưa chạy; giả thuyết dựa trên kết quả ESV-Gap." |
| "Embedding cho biết hai chủ đề chưa liên quan." | "Embedding chỉ dùng để tìm bài; GapCast cho thấy nó ngang đoán ngẫu nhiên." |

## Phần 1. Bối cảnh, giải pháp và thiết kế (khoảng 6 phút)

### Slide 1. LumiGap (slide tiêu đề)

**Thời lượng:** 0:30 · **Người nói:** Nguyễn Đức Hoàng

Kính chào thầy cô trong hội đồng và thầy hướng dẫn Trương Long. Nhóm GFA26SE61 xin trình bày đề tài LumiGap: hệ thống hỗ trợ phát hiện research gap và quản lý học thuật dành cho sinh viên nghiên cứu.

LumiGap đang chạy thật trên web tại lumigap.io.vn và có ứng dụng mobile viết bằng Flutter. Trong buổi hôm nay, nhóm sẽ trình bày vấn đề, giải pháp, cơ sở khoa học cho cách hệ thống tìm research gap, sau đó demo bốn workflow chính.

### Slide 2. Project team

**Thời lượng:** 0:30 · **Người nói:** Nguyễn Đức Hoàng

Nhóm có năm thành viên. Bạn Lê Anh Hòa là trưởng nhóm, phụ trách phân tích research gap và Gap Closure Protocol. Bạn Nguyễn Đình Thanh phụ trách không gian làm việc của dự án nghiên cứu. Bạn Hồ Đình Anh phụ trách app mobile Flutter, cộng đồng và diễn đàn. Bạn Phan Lý Văn Khoa phụ trách phân tích xu hướng. Em, Nguyễn Đức Hoàng, phụ trách yêu cầu và tài liệu, từ Report 1 đến Report 7.

### Slide 3. Problems & context

**Thời lượng:** 1:00 · **Người nói:** Nguyễn Đức Hoàng

Khi sinh viên bắt đầu nghiên cứu, nhóm nhận thấy ba vấn đề, và mỗi vấn đề đều có nguồn khảo sát.

PB-01, quy trình bị phân mảnh. Khảo sát của Kramer và Bosman với hơn 20.000 phản hồi cho thấy nhà nghiên cứu dùng hơn 600 công cụ cho 17 hoạt động khác nhau: tìm bài, đọc, tổng hợp, viết. Hệ quả là bằng chứng rất khó truy vết từ giai đoạn này sang giai đoạn khác.

PB-02, đây là trọng tâm của đề tài: research gap không được kiểm chứng. Nghiên cứu của Pan và cộng sự năm 2026 trên 305 sinh viên cho thấy phê bình tài liệu và xác định gap là kỹ năng khó nhất, điểm trung bình 3,82. Sinh viên thường chọn một gap mà không kiểm tra xem đã có bài nào trả lời nó chưa, nên dễ chọn câu hỏi yếu hoặc đã có người làm.

PB-03, khó tiếp cận mentor. Việc tìm giảng viên hướng dẫn hay người phản biện thường phụ thuộc vào quan hệ cá nhân, như các nghiên cứu của Sharma năm 2022 và Morales năm 2024 đã chỉ ra.

### Slide 4. LumiGap connects research evidence, gap assessment and academic collaboration

**Thời lượng:** 0:45 · **Người nói:** Nguyễn Đức Hoàng

Mỗi vấn đề được giải quyết bằng một nhóm workflow. Với PB-01, LumiGap gom tài liệu, bằng chứng và bản thảo vào một workspace, để mọi kết luận đều truy về được bài báo gốc. Với PB-02, mỗi gap đều phải qua bước kiểm tra bằng chứng và đánh giá tính khả thi của cả nhóm. Với PB-03, hệ thống có xác minh giảng viên, kết nối mentor và peer review có cấu trúc.

Phạm vi của đề tài gồm báo cáo nghiên cứu, đánh giá gap, xác minh giảng viên và peer review. Nhóm không làm phân tích cho cố vấn, xuất dữ liệu hay xuất bản tạp chí.

### Slide 5. Academic verification governs access to mentoring and peer review

**Thời lượng:** 0:40 · **Người nói:** Nguyễn Đức Hoàng

Hệ thống có năm tác nhân chính. Khách chỉ được tìm bài và xem xu hướng. Sinh viên hoặc nhà nghiên cứu đã xác thực email thì dùng được báo cáo, gap, dự án và bản thảo. Giảng viên khi chưa được xác minh chỉ dùng các tính năng cơ bản. Chỉ giảng viên đã được xác minh mới được hướng dẫn dự án, phản biện bản thảo và thẩm định gap. Quản trị viên quản lý người dùng, kho dữ liệu và việc xác minh.

Lưu ý: "gap expert" không phải một loại tài khoản riêng mà là quyền GAP_VALIDATION của giảng viên đã xác minh. Quyền được kiểm tra theo từng tài nguyên và từng hành động.

### Slide 6. LumiGap supports research from discovery to manuscript review

**Thời lượng:** 0:40 · **Người nói:** Nguyễn Đức Hoàng

LumiGap có sáu tính năng chính, đi theo vòng đời một nghiên cứu: tìm tài liệu và xu hướng, viết báo cáo có trích dẫn, phát hiện research gap, quản lý dự án, kết nối mentor, và peer review bản thảo.

Ô được tô màu, Research Gap Discovery, là phần nhóm đầu tư nghiên cứu nhiều nhất, và cũng là phần sẽ được trình bày kỹ ở phần sau.

### Slide 7. The workflows that carry the product

**Thời lượng:** 0:45 · **Người nói:** Nguyễn Đức Hoàng

Sản phẩm được dẫn dắt bởi bốn workflow. WF-01: sinh viên đặt câu hỏi và nhận một báo cáo mà mọi nhận định đều trích dẫn bài gốc; nếu job trả phí thất bại thì hoàn credit đúng một lần. WF-02: nhóm dự án chạy phân tích gap trên các bài đã chọn; một gap được cả nhóm ủng hộ thì mới trở thành câu hỏi nghiên cứu. WF-03: nộp bản thảo và peer review theo rubric; mọi bản sửa đều không thể chỉnh sửa lại và truy vết được. WF-04: giảng viên nộp minh chứng vị trí để được xác minh.

> **Lưu ý**
> - Câu chuyển tiếp: "Trước khi đi vào gap, em xin nói nhanh về công nghệ và kiến trúc."

### Slide 8. Technology

**Thời lượng:** 0:30 · **Người nói:** Nguyễn Đức Hoàng

Về công nghệ: web dùng React 18 và Vite, có soạn thảo cộng tác bằng CodeMirror và Yjs; mobile dùng Flutter. Backend là Node.js 22 với Express 5 và Prisma, kèm 14 worker BullMQ. Dữ liệu lưu trên PostgreSQL 16 có pgvector để tìm kiếm ngữ nghĩa, Redis dùng cho hàng đợi và cache. Phần AI dùng Google Gemini cho sinh văn bản và embedding 768 chiều, cộng thêm một dịch vụ reviewer viết bằng Python.

### Slide 9. System architecture

**Thời lượng:** 0:45 · **Người nói:** Nguyễn Đức Hoàng

Kiến trúc là một modular monolith viết bằng Express 5. Mọi tác vụ dài, đặc biệt là các lời gọi AI, không chạy trong request mà được đưa vào hàng đợi và xử lý bởi 14 worker riêng. Nhờ vậy người dùng không phải chờ, và job lỗi được thử lại và hoàn credit.

Reviewer AI viết bằng Python và trình biên dịch LaTeX chạy trong sandbox là hai dịch vụ tách riêng. Toàn bộ dữ liệu, kể cả vector, nằm trong một PostgreSQL. Đánh đổi là cả hệ thống deploy chung một khối và các module scale cùng nhau, điều này chấp nhận được ở quy mô capstone.

> **Lưu ý**
> - Câu chuyển tiếp (chuyển người nói): "Phần tiếp theo trả lời câu hỏi quan trọng nhất: làm sao biết gap mà LumiGap đưa ra không phải do AI bịa? Bạn Hòa sẽ trình bày."

## Phần 2. Cơ sở khoa học cho cách LumiGap tìm research gap (khoảng 8 phút)

### Slide 10. The LLM proposes; evidence decides

**Thời lượng:** 1:30 · **Người nói:** Lê Anh Hòa

Nhóm biết câu hỏi hội đồng sẽ đặt ra là: "Gap này có phải AI bịa ra không?" Câu trả lời của nhóm là: trong LumiGap, LLM không có quyền quyết định. LLM chỉ được đề xuất ứng viên. Từ một câu do AI viết đến một câu hỏi nghiên cứu phải đi qua năm cổng, và mỗi cổng là code, không phải prompt.

Cổng 1, Ground: mọi bài được trích, mọi câu trích dẫn và cặp khái niệm phải có nguyên văn trong evidence pack. Sai một chữ là candidate bị loại; server không bao giờ tự sửa trích dẫn hộ model.

Cổng 2, Measure: đo số bài có cả hai khái niệm so với số kỳ vọng, trên corpus nội bộ rồi lặp lại trên OpenAlex. Nếu OpenAlex cho thấy cặp này đã được nghiên cứu nhiều, tín hiệu bị phủ quyết.

Cổng 3, Challenge: hệ thống chủ động đi tìm những bài có thể đã trả lời gap. Model chỉ được bỏ hoặc thu hẹp gap khi đưa ra được câu trích nguyên văn từ bài đó.

Cổng 4, Certify: closure check trả về một trong ba kết luận CLOSED, ABSTAIN hoặc OPEN_CERTIFIED, kèm cận sai số. Cổng 5, Decide: chính nhóm nghiên cứu quyết định, dựa trên bằng chứng đã được người đọc và duyệt.

Điểm cuối cùng: độ tự tin mà model tự báo không bao giờ được dùng làm bằng chứng. Trong phân tích dự án, giá trị này được lưu bằng 0.

> **Lưu ý**
> - Chỉ tay theo năm vòng tròn từ trái sang phải; dừng một nhịp ở dòng chữ đỏ "Rejects" của mỗi cổng.
> - Câu chốt nên nói chậm: "Thứ AI nói ra không được tính là bằng chứng; chỉ câu trích từ bài báo thật mới được tính."

### Slide 11. A missing link is only a candidate gap

**Thời lượng:** 1:15 · **Người nói:** Lê Anh Hòa

Năm cổng đó xuất phát từ năm nguyên tắc, và mỗi nguyên tắc đều có số liệu, không phải ý kiến chủ quan.

P1: hai khái niệm đã phổ biến mà chưa có bài nào nghiên cứu chung chỉ là một ứng viên. Đây là ý tưởng gốc của Swanson năm 1986, và cũng là định nghĩa "structural gap" mà nhóm dùng trong bài GapCast-6G.

P2: không tìm thấy không có nghĩa là không tồn tại, "absence of evidence is not evidence of absence" của Altman và Bland. Trong bài ESV-Gap, nhóm đo được bộ trích xuất quan hệ bỏ sót 22,2% quan hệ thật, khoảng tin cậy 95% từ 11,7 đến 38,1%. Vậy một cạnh bị thiếu trong đồ thị tri thức không chứng minh được gì.

P3: hai khái niệm cùng xuất hiện trong một bài không có nghĩa là bài đó đã trả lời câu hỏi. Trong ESV-Gap, nếu chỉ đếm đồng xuất hiện thì ứng viên C2 bị bác bỏ nhầm, vì bài báo kia chỉ nhắc C2 như một hạn chế còn bỏ ngỏ.

P4: gap thay đổi theo thời gian, và gap trông nổi bật nhất lại bị lấp nhanh nhất, 30% so với 10%. P5: khi không chắc thì phải từ chối kết luận, theo lý thuyết selective classification của Cortes và Geifman.

Cột bên phải là quy tắc tương ứng trong LumiGap: mọi gap AI đề xuất bắt đầu ở trạng thái PROPOSED; bắt buộc tìm ngoài corpus; muốn đóng gap phải có câu trích nguyên văn từ 20 ký tự; mọi kết luận đều có ngày; và hệ thống ABSTAIN khi có lỗi tìm kiếm hoặc còn tài liệu chưa duyệt.

### Slide 12. Local absence over-promotes gaps: 5 candidates, 1 survives

**Thời lượng:** 1:00 · **Người nói:** Lê Anh Hòa

Đây là bằng chứng thực nghiệm thứ nhất, từ bài ESV-Gap của nhóm, đã được chấp nhận tại hội nghị AMI 2027 và sẽ in trong Springer CCIS. Nhóm chạy trên 150 bài báo về phát hiện xâm nhập IoT dùng deep learning.

Cột đầu tiên: nếu chỉ dựa vào tín hiệu trong corpus nội bộ, như cách phần lớn công cụ "AI tìm gap" đang làm, thì cả năm ứng viên đều được giữ. Khi thêm bước kiểm chứng bên ngoài, ba ứng viên bị bác bỏ bởi các bài đã công bố. Khi thêm kiểm tra nguồn độc lập, một ứng viên nữa bị chuyển cho người duyệt vì bằng chứng duy nhất lại trích từ chính bài gốc. Cuối cùng chỉ còn một ứng viên.

Nói cách khác, trong case study này, bốn trên năm "gap" mà máy đề xuất là sai hoặc chưa đủ căn cứ. Thêm nữa, sáu trên sáu kịch bản lỗi được cố ý tạo ra, như timeout, bị giới hạn tốc độ hay JSON hỏng, đều kết thúc bằng việc từ chối kết luận chứ không phải một khẳng định sai.

> **Lưu ý**
> - Tự nói giới hạn trước khi bị hỏi: "Đây là case study với 5 ứng viên trong một lĩnh vực, không phải ước lượng tổng thể; RQ-1 sẽ kiểm tra trên 20 chủ đề."

### Slide 13. Gaps are moving targets, and the striking ones close first

**Thời lượng:** 1:00 · **Người nói:** Lê Anh Hòa

Bằng chứng thứ hai là bài GapCast-6G, đã được chấp nhận tại INISCOM 2027. Nhóm xây một benchmark gồm 194.221 bài từ OpenAlex và kiểm tra theo đúng trình tự thời gian: chỉ dùng dữ liệu đến năm mốc, rồi xem ba năm sau chuyện gì xảy ra.

Biểu đồ cho thấy ở mỗi năm mốc, từ 14 đến 25% các cặp khái niệm "chưa ai nghiên cứu chung" đã có ít nhất ba bài chung chỉ trong ba năm. Trong 264 gap còn mở năm 2013, 86% đã bị lấp đến năm 2025.

Phát hiện quan trọng nhất là con số 30% so với 10%: những gap trông "hiển nhiên" nhất, tức hai khái niệm rất phổ biến mà chưa có bài chung, lại bị lấp nhanh gấp ba. Một hệ thống chỉ đếm sự vắng mặt sẽ ưu tiên đúng những gap sắp bị người khác làm.

Vì vậy, trong LumiGap, tín hiệu observed/expected chỉ dùng để xếp hạng "nên xem chỗ nào trước". Kết luận do closure check đưa ra, và kết luận luôn gắn với ngày kiểm tra.

### Slide 14. Evidence before a verdict

**Thời lượng:** 1:00 · **Người nói:** Lê Anh Hòa

Đây là luật quyết định của closure check. Luật được áp dụng theo thứ tự và luật đầu tiên thỏa mãn sẽ quyết định, giống hệt cấu trúc hàm quyết định trong ESV-Gap.

Một: nếu có một bài đã được sàng lọc trả lời được gap, kèm câu trích nguyên văn từ 20 ký tự, gap là CLOSED. Bác bỏ luôn có ưu tiên cao nhất.

Hai: nếu có lỗi tìm kiếm, còn tài liệu chưa được duyệt, thiếu hiệu chuẩn, hoặc cận sai số quá rộng, hệ thống ABSTAIN, tức từ chối kết luận.

Ba: chỉ khi đã tìm, đã sàng lọc, đã hiệu chuẩn mà không có bài nào trả lời, gap mới là OPEN_CERTIFIED. Ngay cả khi đó vẫn phải có cận sai số B không quá 0,2. B được tính bằng cận trên Clopper–Pearson 95% của tỉ lệ bỏ sót, đo trên những câu hỏi hiệu chuẩn đã biết trước đáp án.

Nguyên tắc nằm ngay trong code: thiếu thông tin không bao giờ được coi là không có bằng chứng. Bên phải: để một gap thành câu hỏi nghiên cứu, nhóm cần đủ ba điều kiện: bằng chứng ủng hộ đã duyệt, đánh giá khả thi không phải NOT_FEASIBLE, và chưa có closure check nào kết luận CLOSED.

> **Lưu ý**
> - Nếu bị hỏi "B lấy ở đâu ra?": chuyển sang slide backup 45 (decision logic). Mọi con số đều in trong dossier của lần kiểm tra và tính lại bằng tay được.

### Slide 15. What LumiGap takes from our papers

**Thời lượng:** 0:45 · **Người nói:** Lê Anh Hòa

Slide này trả lời câu hỏi: bài báo liên quan gì tới sản phẩm? Mỗi thành phần trong bài báo đều có file code tương ứng. Kiểm tra nguồn gốc và câu trích nguyên văn của ESV-Gap chính là bước grounding. Tìm kiếm từ vựng ở Stage A1 là bước tìm bài phản bác trên OpenAlex. Kiểm tra ngữ nghĩa ở Stage A2 là ba nhãn ANSWERS, PARTIAL, UNRELATED kèm câu trích. Còn GapCast là cơ sở cho kiểm định observed/expected.

Cột phải là những điểm khác biệt mà nhóm muốn nói rõ: LumiGap mới tách nguồn theo bài báo, chưa tách theo tác giả; không dùng luật Heaps mà đo sai số của cả quy trình tìm kiếm; và mô hình dự báo của GapCast chưa được đưa vào sản phẩm.

### Slide 16. Prior work and accepted papers

**Thời lượng:** 0:30 · **Người nói:** Lê Anh Hòa

Đây là hai bài báo của nhóm. ESV-Gap: giữ một gap chỉ khi không có bài nào bác bỏ và có bài độc lập ủng hộ; đã được chấp nhận tại AMI 2027. GapCast-6G: dự báo gap nào sẽ được lấp trong ba năm, mô hình đạt AUC trung bình 0,809 so với 0,659 của Adamic–Adar; đã được chấp nhận tại INISCOM 2027.

Nhóm xin lưu ý: các con số này thuộc về hai bài báo, không phải kết quả của RQ-1. Công trình gần nhất của nước ngoài là Science4Cast của Krenn và cộng sự năm 2023.

### Slide 17. RQ-1: do evidence checks give more genuine gaps?

**Thời lượng:** 0:45 · **Người nói:** Lê Anh Hòa

Câu hỏi nghiên cứu RQ-1: các bước kiểm tra bằng chứng có thật sự cho ra nhiều gap đúng hơn không? Nhóm so sánh ba cấu hình: A chỉ có LLM; B thêm kiểm định observed/expected trên corpus nội bộ; C là sản phẩm hiện tại, thêm quyền phủ quyết của OpenAlex.

Dữ liệu là 20 chủ đề tin học được cố định trước khi chạy, không tinh chỉnh gì. Chỉ số là precision của các gap được giữ, kèm khoảng tin cậy bootstrap 95%. Hai người gán nhãn độc lập, không biết gap đến từ cấu hình nào, và nhóm báo cáo hệ số Cohen's kappa. Một bước kiểm tra chỉ được giữ nếu nó làm precision tăng.

Nhóm kỳ vọng C tốt hơn A vì kết quả của ESV-Gap. Tuy nhiên nhóm xin nói thẳng: thí nghiệm chưa chạy, đang chờ thầy hướng dẫn duyệt, và nhóm không công bố con số nào.

> **Lưu ý**
> - Câu chuyển tiếp: "Lý thuyết là vậy, bây giờ nhóm xin demo để thầy cô thấy các nguyên tắc này trong sản phẩm thật."

## Phần 3. Demo bốn workflow (khoảng 9 phút)

### Slide 18. WORKFLOWS

**Thời lượng:** 0:30 · **Người nói:** Phan Lý Văn Khoa

Nhóm sẽ demo theo thứ tự: S1, dự báo xu hướng để chọn câu hỏi; WF-01, báo cáo có trích dẫn; WF-02, phát hiện và đánh giá gap; WF-04, xác minh giảng viên; cuối cùng WF-03, nộp bản thảo và peer review, rồi truy ngược từ bản phản biện về gap và bằng chứng. Toàn bộ chạy trên một dự án thật trên lumigap.io.vn.

> **Lưu ý**
> - Trước buổi bảo vệ: đăng nhập sẵn mỗi vai một tab (sinh viên, giảng viên, admin); kiểm tra số credit; chuẩn bị sẵn một dự án đã có đủ bài để phân tích gap, phòng khi worker chạy chậm.

### Slide 19. 01 Evidence-Grounded Analytical Report

**Thời lượng:** 0:05 · **Người nói:** Phan Lý Văn Khoa

Workflow đầu tiên: báo cáo phân tích có bằng chứng.

### Slide 20. WF-01 Evidence-grounded report

**Thời lượng:** 2:00 · **Người nói:** Phan Lý Văn Khoa → Nguyễn Đình Thanh

(Khoa) Em bắt đầu từ trang Trends: dự báo xu hướng gợi ý một hướng đang lên, và em chọn câu hỏi Q1 từ đó. Từ research brief, em tạo dự án với năm bài khởi đầu.

(Thanh) Trong dự án, em nhập chủ đề và câu hỏi Q1. Trước khi trả phí, hệ thống cho xem evidence pack miễn phí: đây là các bài sẽ được dùng làm bằng chứng. Người dùng có thể bỏ bài yếu hoặc thêm bài, để AI chỉ viết từ những bài mình đã duyệt.

Em bấm tạo báo cáo, tốn 50 credit. Việc viết chạy ở worker phía sau. Khi xong, mỗi nhận định trong báo cáo đều có trích dẫn. Em bấm vào một trích dẫn, mở đúng bài gốc, và thêm bài đó vào dự án.

Hai trường hợp ngoại lệ: chạy lại đúng báo cáo đó thì trúng cache và được hoàn 50 credit đúng một lần; không đủ credit thì bị chặn trước khi trừ tiền.

### Slide 21. WF-01 activity diagram

**Thời lượng:** 0:15 · **Người nói:** Nguyễn Đình Thanh

Đây là activity diagram của WF-01, vẽ trực tiếp từ code. Các quy tắc nghiệp vụ, như kiểm tra credit, hoàn tiền một lần và thử lại tối đa 5 lần, đều được đánh mã BR để đối chiếu với tài liệu.

> **Lưu ý**
> - Có thể bỏ qua nếu thiếu thời gian.

### Slide 22. 02 Discover and Assess Research Gaps

**Thời lượng:** 0:05 · **Người nói:** Lê Anh Hòa

Workflow thứ hai, cũng là trọng tâm của đề tài: phát hiện và đánh giá research gap.

### Slide 23. WF-02 Discover and assess research gaps

**Thời lượng:** 2:30 · **Người nói:** Lê Anh Hòa

Em mở dự án và xem tiến độ bằng chứng: các bài đã được đưa vào. Em chạy phân tích gap trên các bài này, tốn 30 credit.

Gap worker đề xuất các candidate. Thầy cô để ý ba điều trên màn hình, chính là năm cổng vừa trình bày. Thứ nhất, mỗi candidate có câu trích nguyên văn từ bài nguồn, bấm vào là thấy đoạn gốc. Thứ hai, mỗi candidate đi kèm các bài "possible counter" mà hệ thống tự tìm trên OpenAlex. Thứ ba, trạng thái ban đầu là PROPOSED, tức chỉ là ứng viên, chưa phải gap đã được xác nhận.

Sau đó, em tự đọc và liên kết bằng chứng ủng hộ đã duyệt. Em và một bạn cùng nhóm đánh giá tính khả thi. Cả nhóm ghi nhận ủng hộ, kèm lý do. Cuối cùng, gap trở thành câu hỏi nghiên cứu Q2 trong kế hoạch.

Ngoại lệ: nếu không khả thi, hoặc một closure check đã kết luận CLOSED, hệ thống từ chối ghi nhận ủng hộ. Thẩm định của chuyên gia là tùy chọn và không chặn quyết định của nhóm.

> **Lưu ý**
> - Đây là đoạn demo quan trọng nhất. Rê chuột chậm vào câu trích nguyên văn và danh sách possible counter.
> - Nếu đã chuẩn bị sẵn một closure check, mở kết quả của nó để cho thấy ba nhãn CLOSED / ABSTAIN / OPEN_CERTIFIED và dossier.

### Slide 24. WF-02 activity diagram

**Thời lượng:** 0:15 · **Người nói:** Lê Anh Hòa

Activity diagram của WF-02, vẽ từ code: tối đa 5 gap mỗi lần phân tích; thêm bằng chứng mới hoặc sửa gap thì gap quay về PROPOSED; muốn ghi nhận ủng hộ phải thỏa quy tắc BR-95.

> **Lưu ý**
> - Có thể bỏ qua nếu thiếu thời gian.

### Slide 25. 04 Lecturer Position Verification

**Thời lượng:** 0:05 · **Người nói:** Hồ Đình Anh

Trước khi giảng viên được phản biện, họ phải được xác minh. Đó là workflow 04.

### Slide 26. WF-04 Lecturer verification

**Thời lượng:** 1:30 · **Người nói:** Hồ Đình Anh

Em đăng nhập bằng tài khoản giảng viên chưa xác minh. Em thử mở phần review: hệ thống không cho phép. Em nộp minh chứng vị trí, từ 1 đến 6 file PDF, và yêu cầu chuyển sang trạng thái PENDING.

Chuyển sang tài khoản admin: admin nhận yêu cầu, đối chiếu minh chứng theo checklist rồi duyệt; trạng thái thành VERIFIED. Quay lại tài khoản giảng viên: quyền phản biện và hướng dẫn đã được mở.

Ngoại lệ: nộp yêu cầu thứ hai khi yêu cầu trước còn PENDING sẽ bị từ chối theo BR-13. Admin cũng có thể yêu cầu bổ sung thông tin hoặc từ chối.

> **Lưu ý**
> - Nếu thời gian cho phép, cho xem màn hình tương ứng trên app mobile.

### Slide 27. WF-04 activity diagram

**Thời lượng:** 0:10 · **Người nói:** Hồ Đình Anh

Chỉ yêu cầu đang PENDING mới được quyết định, và người tự gửi yêu cầu không được tự duyệt. Đổi vị trí hoặc cơ quan thì minh chứng cũ hết hiệu lực.

> **Lưu ý**
> - Có thể bỏ qua nếu thiếu thời gian.

### Slide 28. 03 Manuscript Submission and Blind Peer Review

**Thời lượng:** 0:05 · **Người nói:** Hồ Đình Anh

Giảng viên đã được xác minh, giờ có thể phản biện. Workflow cuối: nộp bản thảo và phản biện kín.

### Slide 29. WF-03 Submission and blind peer review

**Thời lượng:** 2:00 · **Người nói:** Hồ Đình Anh

Tác giả viết bản thảo M1, trong đó trích dẫn bằng chứng của gap từ WF-02, rồi nộp M1 dưới dạng PDF. Tác giả yêu cầu phản biện theo rubric phiên bản 1.0 và chọn một giảng viên đã xác minh, không thuộc dự án.

Giảng viên phản biện kín theo rubric và yêu cầu sửa lớn. Tác giả nộp bản sửa mới. Cuối cùng, từ bản phản biện, em truy ngược về gap và bằng chứng ban đầu: toàn bộ chuỗi từ xu hướng, báo cáo, gap, bản thảo đến phản biện đều nối với nhau.

Ngoại lệ: một vòng phản biện đã nộp thì không sửa được, hệ thống báo "Submitted responses are immutable"; thành viên dự án không được phản biện dự án của chính mình, theo BR-12.

### Slide 30. WF-03 activity diagram

**Thời lượng:** 0:10 · **Người nói:** Hồ Đình Anh

Activity diagram của WF-03: giảng viên có 14 ngày để nhận lời mời phản biện; mỗi bản sửa và mỗi vòng phản biện đều được lưu lại và không thể thay đổi.

> **Lưu ý**
> - Có thể bỏ qua nếu thiếu thời gian.

## Phần 4. Kết quả và kết thúc (khoảng 2 phút)

### Slide 31. Delivered results and scope

**Thời lượng:** 0:45 · **Người nói:** Nguyễn Đức Hoàng

Về kết quả: nhóm đã hoàn thành bốn workflow chính trên web đang chạy thật, app Flutter cho Android và iOS, luồng từ dự báo xu hướng đến research brief và dự án, và thanh toán PayOS trong đó webhook gửi trùng chỉ cộng credit một lần.

Nhóm cũng nói rõ giới hạn: đầu ra của AI chỉ mang tính tư vấn, không phải phán quyết. Lỗi hoàn tiền DFID-01 đã có bản sửa nhưng chưa merge; chưa có môi trường staging. Thí nghiệm RQ-1 và các ngưỡng AI chưa được chạy.

### Slide 32. Testing and verified results

**Thời lượng:** 1:00 · **Người nói:** Nguyễn Đức Hoàng

Về kiểm thử: 129 trên 139 test case đã cam kết đạt, tức 92,8%; 127 trên 127 unit test; 168 trên 168 API integration test. Tuy nhiên, chỉ 2 trên 5 workflow chạy đạt từ đầu đến cuối trên production.

Theo mục tiêu: OBJ-01, báo cáo và gap có bằng chứng, đạt: 144 trên 144 nhận định có trích dẫn, 52 trên 52 gap có bài nguồn; việc kiểm tra thủ công vẫn đang chờ. Các mục tiêu về phản biện kín, chỉ giảng viên đã xác minh được phản biện, và độ ổn định thanh toán đạt một phần, vì kiểm thử đầu cuối chưa chạy hết và còn hai lỗi mở.

> **Lưu ý**
> - Nếu hội đồng hỏi về các ngưỡng chưa đạt, mở slide backup 42 và trả lời thẳng: CI đang bỏ qua các test tự động; demo ngoại lệ 0/5 trong lần chạy RUN-18.

### Slide 33. THANK YOU

**Thời lượng:** 0:15 · **Người nói:** Lê Anh Hòa

Tóm lại, LumiGap không để AI quyết định đâu là research gap. AI đề xuất, bằng chứng quyết định, và con người chịu trách nhiệm cuối cùng. Nhóm xin cảm ơn thầy cô đã lắng nghe.

### Slide 34. Q&A

**Người nói:** Cả nhóm

Nhóm rất mong nhận được câu hỏi và góp ý của thầy cô.

> **Lưu ý**
> - Quy ước trả lời: câu về gap và AI do Hòa trả lời; trend do Khoa; workspace và báo cáo do Thanh; mobile, forum, xác minh và peer review do Anh; yêu cầu, kiểm thử và tài liệu do Hoàng.
> - Trả lời theo khung: trả lời thẳng trong một câu, đưa con số hoặc file code, rồi nói giới hạn nếu có. Không nói vòng.

## Phần 5. Slide backup: chỉ mở khi hội đồng hỏi (dùng khi cần)

### Slide 35. Deployment and demo set-up

**Người nói:** Nguyễn Đình Thanh

**Mở khi được hỏi:** Hệ thống được deploy thế nào? Bảo mật ra sao?

Toàn bộ chạy trên một máy ảo Azure bằng Docker Compose. Chỉ Caddy mở ra Internet, có HTTPS từ Let's Encrypt; mọi container khác nằm trong mạng nội bộ. Mỗi lần push lên main, GitHub Actions kiểm tra type rồi deploy lại. Mỗi vai có một tài khoản demo chuẩn bị sẵn, không reset trên production.

### Slide 36. System context and actors

**Người nói:** Nguyễn Đức Hoàng

**Mở khi được hỏi:** Hệ thống tích hợp với những dịch vụ ngoài nào?

Sơ đồ ngữ cảnh: đăng nhập qua Google OIDC và ORCID; dữ liệu học thuật lấy từ OpenAlex và Crossref; LLM provider dùng cho sinh văn bản và embedding; PayOS cho thanh toán; SMTP và FCM để gửi thông báo.

### Slide 37. Logical ERD

**Người nói:** Nguyễn Đức Hoàng

**Mở khi được hỏi:** Thiết kế cơ sở dữ liệu thế nào?

ERD logic chia theo miền: định danh và xác minh, kho bài báo, phân tích AI, dự án, bản thảo và phản biện, cộng đồng, credit và thông báo. Chi tiết nằm ở Report 4, mục 2.2.

### Slide 38. Conceptual ERD

**Người nói:** Nguyễn Đức Hoàng

**Mở khi được hỏi:** Các thực thể chính và quan hệ giữa chúng?

ERD mức khái niệm dạng crow's foot. Trung tâm là User và Project; ResearchGap nối với Paper qua bằng chứng ủng hộ và phản bác, và với GapValidation cho thẩm định chuyên gia.

### Slide 39. WF-01 worker: a failed paid job is refunded once

**Người nói:** Nguyễn Đình Thanh

**Mở khi được hỏi:** Nếu job AI lỗi thì người dùng có mất credit không?

Không. Worker nhận job, lấy bằng chứng bằng vector search, và nếu embedding lỗi thì chuyển sang tìm kiếm văn bản. Không có bằng chứng thì job thất bại và được hoàn credit đúng một lần. Trích dẫn không hợp lệ hoặc LLM lỗi thì BullMQ thử lại; hết lượt thử thì đánh dấu thất bại và hoàn tiền. Trúng cache thì cũng hoàn tiền.

### Slide 40. RQ-1 evaluation design

**Người nói:** Lê Anh Hòa

**Mở khi được hỏi:** Thiết kế đánh giá RQ-1 chi tiết ra sao? Làm sao tránh thiên lệch?

Ứng viên từ ba cấu hình được trộn chung và xáo thứ tự, nên người gán nhãn không biết ứng viên đến từ cấu hình nào. Hai người gán nhãn độc lập; khi bất đồng thì thầy hướng dẫn quyết định. Một bước kiểm tra chỉ được giữ khi precision tăng, các khoảng tin cậy không chồng lên nhau và vẫn giữ được ít nhất một nửa số gap đúng. Tiêu chí này được cố định trước khi chạy.

### Slide 41. Sources for the problem statement

**Người nói:** Nguyễn Đức Hoàng

**Mở khi được hỏi:** Số liệu ở phần vấn đề lấy từ đâu?

Năm nguồn: Kramer và Bosman 2016 cho PB-01; Nogueira 2025 cho PB-01; Pan, Xie và Zhang 2026 cho PB-02; Sharma 2022 và Morales 2024 cho PB-03. Đầy đủ DOI trên slide.

### Slide 42. Council thresholds against recorded test results

**Người nói:** Nguyễn Đức Hoàng

**Mở khi được hỏi:** Nhóm đã đạt các ngưỡng của hội đồng chưa?

Bốn ngưỡng đạt: số test case vượt cam kết, 139 so với 79; 92,8% test đạt; 15/15 tính năng bắt buộc đạt; số lỗi Critical và Major vừa chạm giới hạn. Hai ngưỡng chưa đạt: CI đang bỏ qua các test tự động, và demo ngoại lệ đạt 0/5 trong lần chạy RUN-18. Ngưỡng về use case của Report 3 đang chờ nhóm xác nhận.

> **Lưu ý**
> - Trả lời thẳng, không biện minh dài, rồi nói kế hoạch khắc phục.

### Slide 43. Gate 1: the model must quote its sources

**Người nói:** Lê Anh Hòa

**Mở khi được hỏi:** Làm sao biết AI không bịa trích dẫn?

Nhóm không tin AI. Bên trái là thứ model trả về; bên phải là sáu bước server kiểm tra. Mỗi bài được trích phải có trong evidence pack. Mỗi bài phải có một câu trích, và câu đó phải tìm thấy nguyên văn trong đúng đoạn đã index. Phần lập luận phải nhắc tới mọi bài ủng hộ. Hai khái niệm phải xuất hiện trong văn bản bằng chứng.

Sai một bước là loại cả candidate; server không bao giờ tự tạo trích dẫn thay thế. Con số 0,9 mà model tự tin báo về bị bỏ, lưu bằng 0. Code nằm ở project-gap-candidates.ts, có unit test.

### Slide 44. Gate 2: observed vs expected, then the OpenAlex veto

**Người nói:** Lê Anh Hòa

**Mở khi được hỏi:** Tại sao không chỉ đếm số bài chung bằng 0? Kiểm định thống kê ở đây là gì?

Vì đếm 0 bỏ qua độ phổ biến của từng khái niệm. Hai khái niệm hiếm thì không có bài chung là bình thường; hai khái niệm phổ biến mà không có bài chung mới đáng chú ý. E là số bài chung kỳ vọng nếu hai khái niệm độc lập; R là tỉ lệ thực tế trên kỳ vọng; p là xác suất Poisson. Hệ thống có hiệu chỉnh Bonferroni khi kiểm nhiều cặp cùng lúc.

Ví dụ minh họa: E bằng 4,8 mà thực tế bằng 0, p khoảng 0,008, nhỏ hơn 0,017, nên cặp này được xếp hạng cao. Sau đó OpenAlex chạy lại cùng kiểm định và có thể phủ quyết. Nhưng theo GapCast, chính những cặp này lại hay bị lấp nhanh, nên tín hiệu chỉ để xếp hạng, không bao giờ để kết luận.

### Slide 45. Same decision logic as ESV-Gap

**Người nói:** Lê Anh Hòa

**Mở khi được hỏi:** Closure check của LumiGap liên quan gì tới bài ESV-Gap? Cận sai số B ở đâu ra?

Bên trái là công thức 2 và 3 trong ESV-Gap; bên phải là hàm decideClosure trong closure.rules.ts. Cả hai có ba nguyên tắc chung: bác bỏ được ưu tiên cao nhất; kiểm chứng chưa đầy đủ thì phải từ chối kết luận; chỉ bằng chứng có câu trích mới được tính.

Có hai khác biệt. Thứ nhất, LumiGap không dùng kiểm tra độ bão hòa corpus như ESV-Gap mà tính cận sai số B: cận trên Clopper–Pearson một phía, độ tin cậy 95%, của tỉ lệ hệ thống bỏ sót trên các câu hỏi hiệu chuẩn đã biết đáp án. Thứ hai, việc kiểm tra nguồn độc lập được chuyển sang bước nhóm ghi nhận ủng hộ.

### Slide 46. Worked case: what an unchecked agent would have claimed

**Người nói:** Lê Anh Hòa

**Mở khi được hỏi:** Cho một ví dụ cụ thể về gap mà AI đề xuất sai?

Đây là năm ứng viên thật trong ESV-Gap. C1, tấn công zero-day: đã có bài của Nitrat và cộng sự năm 2025 đạt 82%. C3, testbed công nghiệp: Ogundokun 2025 đạt 99,6%. C5, phòng thủ tấn công đối kháng: Nguyen 2025 đạt 98,73%. Cả ba đều có DOI. C2 bị chuyển cho người duyệt vì nguồn ủng hộ tự trích chính nó. Chỉ C4, chi phí tính toán trên thiết bị biên, được ba bài độc lập năm 2026 xác nhận là còn mở. Nếu không kiểm chứng, cả năm sẽ được báo cáo là gap.

### Slide 47. Which signals actually predict that a gap will close

**Người nói:** Lê Anh Hòa

**Mở khi được hỏi:** Sao không dùng embedding similarity để quyết định gap? Tín hiệu nào đáng tin?

Trong GapCast, chỉ dùng độ tương đồng embedding thì AUC là 0,525, ngang đoán ngẫu nhiên. Độ phổ biến và tốc độ tăng trưởng đóng góp phần lớn tín hiệu, với AUC 0,776. Vì vậy LumiGap chỉ dùng embedding để tìm bài đưa vào sàng lọc, không dùng để kết luận gap, và lưu xu hướng của hai chủ đề cha cạnh số liệu O/E. Xác suất của mô hình chưa được hiệu chuẩn, nên LumiGap chỉ hiển thị thứ hạng và kết luận có ngày, không hiển thị "xác suất mới".

### Slide 48. What the evidence shows, and what it does not

**Người nói:** Lê Anh Hòa

**Mở khi được hỏi:** Kết quả của các bài báo có tổng quát hóa được không? Nhóm claim tới đâu?

Nhóm phân biệt rõ hai cột. Những gì nhóm claim: sự vắng mặt trong corpus không phải bằng chứng; kiểm chứng ngoài đã chặn 4/5 ứng viên trong một case study đã công bố; gap thay đổi theo thời gian; và LumiGap hiện thực các nguyên tắc này thành luật fail-closed có unit test. Những gì nhóm không claim: tỉ lệ của ESV-Gap đúng cho mọi lĩnh vực; đồng xuất hiện là đã giải quyết; xác suất đã được hiệu chuẩn; RQ-1 đã có câu trả lời; và việc tách nguồn theo tác giả.

### Slide 49. Anticipated questions (1/2)

**Người nói:** Lê Anh Hòa

Hỏi: gap của LumiGap có phải là ảo giác của LLM không? Đáp: đầu ra của LLM chỉ là candidate. Nó chỉ tồn tại khi mọi câu trích khớp đoạn đã index, không có bài nào trong corpus hay OpenAlex trả lời nó, và nhóm đã liên kết bằng chứng đã duyệt. Độ tự tin của model không được dùng.

Hỏi: tín hiệu O/E chọn đúng những cặp bị lấp nhanh nhất? Đáp: đúng, GapCast cho thấy điều đó. Vì vậy O/E chỉ để xếp hạng; closure check mới quyết định, kết luận có ngày và chạy lại được.

Hỏi: ESV-Gap chỉ có năm ứng viên? Đáp: đó là case study, chính bài báo nói vậy. Nó là cơ sở thiết kế; RQ-1 trên 20 chủ đề mới là phép kiểm tra, và nhóm chưa công bố số nào.

### Slide 50. Anticipated questions (2/2)

**Người nói:** Lê Anh Hòa

Hỏi: 0,20 và 0,05 ở đâu ra? Đáp: là quy ước cố định trước khi đánh giá, không tinh chỉnh. B được tính cho từng lần kiểm tra, in trong dossier và tính lại bằng tay được.

Hỏi: OpenAlex bị lỗi thì sao? Đáp: truy vấn lỗi được ghi là SEARCH_ERRORS nên closure check ABSTAIN. Tín hiệu O/E quay về dùng số liệu nội bộ, nhưng nó chỉ xếp hạng và không bao giờ làm gap thành OPEN_CERTIFIED.

Hỏi: sao không tách nguồn theo tác giả như ESV-Gap? Đáp: LumiGap loại các bài gốc sinh ra gap và yêu cầu nhóm tự duyệt bằng chứng ủng hộ. Tách theo tác giả là hướng phát triển tiếp theo.

### Slide 51. References for the gap reasoning

**Người nói:** Lê Anh Hòa

**Mở khi được hỏi:** Tài liệu tham khảo cho phần lập luận?

Danh sách gồm hai bài của nhóm, các công trình nền tảng (Swanson 1986, Altman và Bland 1995, Clopper và Pearson 1934), lý thuyết selective classification (Cortes 2016, Geifman 2017), cùng các công trình liên quan như Science4Cast và SciFact.
