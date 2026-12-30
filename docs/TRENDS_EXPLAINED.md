# Giải thích trang Trends (Xu hướng) bằng lời đơn giản

> File này giải thích **mọi phương pháp và con số** trên trang Trends của LumiGap, kèm ảnh chụp từ trang thật.
> Ảnh và số liệu chụp ngày **28/12/2026** tại phạm vi **Toàn ngành CNTT**. Chạy lại sau này, con số sẽ khác nhưng cách đọc vẫn vậy.
> Ví dụ xuyên suốt là chủ đề **Artificial Intelligence in Education** (AI trong giáo dục).

---

## Mục lục

1. [Đọc trong 2 phút](#1-đọc-trong-2-phút)
2. [Dữ liệu và "thị phần"](#2-dữ-liệu-và-thị-phần)
3. [Kết luận xu hướng: chủ đề đã tăng hay giảm?](#3-kết-luận-xu-hướng-chủ-đề-đã-tăng-hay-giảm)
4. [Danh sách chủ đề: so nhiều chủ đề với nhau](#4-danh-sách-chủ-đề-so-nhiều-chủ-đề-với-nhau)
5. [Dự đoán: chủ đề nào sắp tăng nhanh?](#5-dự-đoán-chủ-đề-nào-sắp-tăng-nhanh)
6. [Gợi ý hướng nghiên cứu](#6-gợi-ý-hướng-nghiên-cứu)
7. [Tín hiệu sớm từ từ khoá](#7-tín-hiệu-sớm-từ-từ-khoá)
8. [So sánh chủ đề](#8-so-sánh-chủ-đề)
9. [AI làm gì ở trang này?](#9-ai-làm-gì-ở-trang-này)
10. [Giới hạn cần nhớ](#10-giới-hạn-cần-nhớ)
11. [Câu hỏi hay gặp](#11-câu-hỏi-hay-gặp)
12. [Bảng tra nhanh thuật ngữ](#12-bảng-tra-nhanh-thuật-ngữ)

---

## 1. Đọc trong 2 phút

![Trang Trends](assets/trends/01-tong-quan.png)

Trang Trends trả lời ba câu hỏi khác nhau. Đừng trộn chúng với nhau:

| Câu hỏi | Tên trên trang | Nhìn về | Cách làm |
|---|---|---|---|
| Chủ đề này **đã** tăng hay giảm? | **Kết luận** (Đang tăng, Bão hoà, ...) | Quá khứ, 15 năm | Kiểm định thống kê |
| Chủ đề nào **sắp** tăng nhanh? | **Dự đoán** | Tương lai, đến hết năm sau | Mô hình học từ các năm cũ |
| **Từ khoá** nào mới nổi lên? | **Tín hiệu sớm** | 3 năm gần nhất | So tỷ lệ trước và sau |

Ví dụ đời thường: *Kết luận* giống xem học bạ cũ, *Dự đoán* giống đoán ai sẽ vào top lớp năm sau, *Tín hiệu sớm* giống để ý một từ lóng mới mà cả trường bắt đầu dùng.

**Không câu nào trong ba câu chứng minh đó là khoảng trống nghiên cứu.** Việc đó thuộc trang Phân tích khoảng trống.

---

## 2. Dữ liệu và "thị phần"

### 2.1 Dữ liệu lấy từ đâu?

- Số bài báo lấy từ **OpenAlex**, đếm trên toàn bộ cơ sở dữ liệu của họ, không chỉ các bài đã nhập vào LumiGap.
- Tính 5 loại: bài tạp chí, bài tổng quan, bản thảo (preprint), bài hội nghị, chương sách.
- Mỗi bài chỉ tính cho **một chủ đề chính**, nên không bị đếm hai lần.
- Kết luận chỉ dùng **năm đã kết thúc**. Hiện tại là 2011–2025; năm 2026 bị loại vì chưa trọn.
- Nếu OpenAlex không truy cập được, hệ thống dùng kho nội bộ và luôn ghi **"Chưa đủ dữ liệu"**, không đoán bừa.

### 2.2 Vì sao dùng thị phần mà không dùng số bài?

Vì **cả ngành CNTT đều ra nhiều bài hơn mỗi năm**. Số bài tăng chưa chắc là chủ đề đang được quan tâm hơn.

Ví dụ: bạn được tăng lương 5% nhưng cả công ty tăng 10%. Lương bạn tăng, nhưng vị trí của bạn so với mọi người lại tụt.

```
Thị phần = số bài của chủ đề ÷ tổng số bài ngành CNTT × 100
```

AI trong giáo dục năm 2025: 36.352 bài, chiếm **3,759%** số bài của cả ngành CNTT.

> **"Điểm phần trăm" khác "phần trăm".** Thị phần từ 1% lên 1,5% là tăng **0,5 điểm phần trăm**, nhưng là tăng **50 phần trăm** so với ban đầu.

---

## 3. Kết luận xu hướng: chủ đề đã tăng hay giảm?

Bấm vào một chủ đề, trang chi tiết đi qua **5 bước**. Bước 1–4 giúp bạn *hiểu* dữ liệu. Chỉ bước 5 mới *kết luận*.

### Bước 1. Kiểm tra dữ liệu

![Bước 1](assets/trends/13-buoc-1-kiem-tra.png)

Trước khi tính, hệ thống cho biết đang dùng gì: 15 năm, 64.306 bài, loại năm 2026, không năm nào trống. Nếu phần này không ổn thì đừng tin phần dưới.

### Bước 2. Thống kê mô tả

![Bước 2](assets/trends/14-buoc-2-mo-ta.png)

| Con số | Nghĩa đơn giản | Trong ví dụ (thị phần) |
|---|---|---|
| Trung bình | Cộng lại rồi chia đều | 0,512% |
| Trung vị | Xếp từ nhỏ đến lớn, lấy số **ở giữa** | 0,053% |
| Tứ phân vị thứ nhất và thứ ba | Mốc 25% và mốc 75% | 0,018% và 0,214% |
| Khoảng biến thiên | Lớn nhất trừ nhỏ nhất | 3,752 |
| Phương sai, độ lệch chuẩn | Các năm chênh nhau nhiều hay ít | độ lệch chuẩn 1,066 |
| Hệ số biến thiên | Độ lệch chuẩn ÷ trung bình; càng lớn càng thất thường | 2,08 |
| Độ lệch | Dữ liệu có bị kéo về một phía không | 2,58 (vài năm rất cao) |
| Độ nhọn | Có năm nào quá khác thường không | 6,42 (có) |

**Điều đáng nhìn nhất:** trung bình (0,512) lớn gấp gần 10 lần trung vị (0,053). Nghĩa là vài năm rất cao đã kéo trung bình lên. Giống một tỷ phú bước vào quán cà phê: thu nhập trung bình của quán vọt lên, còn người ngồi giữa vẫn vậy. Vì thế hệ thống ưu tiên dùng **trung vị**.

### Bước 3. Vẽ hình

![Đường xu hướng và phần dư](assets/trends/15-buoc-3-duong-xu-huong.png)

- **Đường xanh:** thị phần thật từng năm.
- **Đường nét đứt (Theil–Sen):** đường xu hướng chung, ít bị vài năm đột biến kéo lệch.
- **Vùng xám:** 5 năm gần nhất, dùng để xét bão hoà.
- **Cột bên dưới (phần dư):** thực tế trừ đường xu hướng. Cột càng cao, năm đó càng lệch.

![Phân phối](assets/trends/16-buoc-3-phan-phoi.png)

Hình hộp cho thấy phần lớn các năm chụm ở mức rất thấp. Ba chấm đỏ tách hẳn sang phải là 2023, 2024 và 2025.

### Bước 4. Tìm năm bất thường

![Bước 4 và 5](assets/trends/17-buoc-4-5-ket-luan.png)

**Cách làm:** xem mỗi năm lệch khỏi đường xu hướng bao nhiêu, rồi so với **mức lệch thông thường** (gọi là MAD). Lệch quá **2,5 lần** thì gắn cờ đỏ.

Ví dụ: bạn thường đi học trễ khoảng 2 phút. Hôm nay trễ 3 phút là bình thường, trễ 40 phút là bất thường.

Năm 2025 có điểm **+38,3**, vượt rất xa mốc 2,5. Đây đúng là giai đoạn ChatGPT bùng nổ.

> Năm bất thường chỉ là **lời nhắc khi đọc**. Nó không bao giờ làm đổi kết luận.

### Bước 5. Kết luận

Bước này dùng ba phép tính nhỏ.

#### a) Mann–Kendall: có xu hướng thật không?

Lấy **từng cặp năm** và hỏi: năm sau cao hơn hay thấp hơn năm trước?

```
S = số cặp tăng − số cặp giảm
```

Ví dụ thị phần 5 năm: 1,0 → 1,2 → 1,1 → 1,5 → 1,8. Có 10 cặp: 9 cặp tăng, 1 cặp giảm, nên S = 8.

Từ S tính ra **p**: *nếu thật ra không có xu hướng gì, khả năng tình cờ thấy dữ liệu nghiêng như vậy là bao nhiêu?*

- **p < 0,05**: khó là tình cờ, công nhận có xu hướng.
- **p ≥ 0,05**: chưa đủ bằng chứng.

Ví dụ trên cho p ≈ 0,086, nên **chưa** được công nhận dù nhìn có vẻ tăng. Nếu cả 10 cặp đều tăng thì p ≈ 0,027 và được công nhận. Đó cũng là lý do cần **ít nhất 5 năm**: với 4 năm, dù tăng liên tục, p vẫn chỉ xuống tới khoảng 0,089.

#### b) Độ dốc Sen: thay đổi nhanh cỡ nào?

Tính độ dốc của mọi cặp năm rồi lấy **số ở giữa**. Vài năm đột biến không kéo lệch được kết quả.

![Số liệu chi tiết và PP top 10%](assets/trends/18-chi-tiet-va-pp.png)

AI trong giáo dục: **+0,034 điểm phần trăm mỗi năm**, khoảng tin cậy 95% là **[+0,017; +0,145]**. Cả khoảng nằm trên 0, nên hướng tăng là rõ.

#### c) Thay đổi tương đối: con số %/năm to nhất trên trang

```
Thay đổi tương đối = độ dốc Sen ÷ trung vị thị phần × 100
```

0,034 ÷ 0,053 ≈ **+62,7%/năm** (hệ thống tính bằng số chưa làm tròn).

> Đọc đúng: mỗi năm thị phần tăng thêm khoảng 62,7% **của mức trung vị**. Đây **không** phải lãi kép "mỗi năm gấp 1,627 lần".

#### d) Chọn nhãn

Hệ thống đi từ trên xuống, khớp dòng nào thì dừng ở dòng đó:

| Thứ tự | Điều kiện | Nhãn |
|---|---|---|
| 1 | Dữ liệu nội bộ, dưới 5 năm, hoặc dưới 30 bài | **Chưa đủ dữ liệu** |
| 2 | Có xu hướng tăng, từ 10 năm trở lên, nhưng 3 năm gần đây **dưới 50% mức đỉnh** | **Qua đỉnh** |
| 3 | Có xu hướng tăng, từ 10 năm trở lên, 5 năm gần đây **gần như đứng yên** (dưới 2%/năm) và vẫn **từ 85% mức đỉnh** | **Bão hoà** |
| 4 | Có xu hướng tăng | **Đang tăng** |
| 5 | Có xu hướng giảm | **Đang giảm** |
| 6 | Không thấy xu hướng rõ | **Ổn định** |

"So với mức đỉnh" = trung vị 3 năm gần nhất ÷ năm cao nhất.

**Tin cậy cao** khi p < 0,01 và có từ 8 năm; còn lại là **trung bình**.

### Nhìn hình để nhớ từng nhãn

**Bão hoà**: *Blockchain Technology Applications and Security*. Tăng mạnh rồi đi ngang: gần đây chỉ +0,4%/năm và đang ở 93% mức đỉnh.

![Bão hoà](assets/trends/20-bao-hoa.png)

**Qua đỉnh**: *COVID-19 epidemiological studies*. Vọt lên năm 2020 rồi rơi, nay chỉ còn 15% mức đỉnh.

![Qua đỉnh](assets/trends/21-qua-dinh.png)

**Đang giảm**: *Peer-to-Peer Network Technologies*, −34,4%/năm.

![Đang giảm](assets/trends/22-giam.png)

**Ổn định**: *Speech Recognition and Synthesis*, p = 0,322. Lên xuống chút ít, không rõ hướng nào.

![Ổn định](assets/trends/23-on-dinh.png)

**Đang tăng** chính là AI trong giáo dục ở bước 3.

### Thông tin thêm, không ảnh hưởng kết luận

**PP(top 10%)**: tỷ lệ bài của chủ đề lọt vào nhóm **10% được trích dẫn nhiều nhất thế giới**, so với bài cùng loại, cùng năm, cùng lĩnh vực con. Trung bình thế giới là 10%. AI trong giáo dục đạt gần 40% năm 2023, cao gấp khoảng 4 lần. Vì chỉ so bài cùng năm nên bài mới không bị thiệt so với bài cũ.

**Từ khoá thay đổi bên trong chủ đề:** chia các năm thành nửa đầu (A) và nửa sau (B), xem từ nào được dùng nhiều hơn hay ít hơn.

![Từ khoá bên trong chủ đề](assets/trends/19-tu-khoa-ben-trong.png)

Ở đây, "ChatGPT" và "Generative AI" đi lên, "Computer-Assisted Instruction" đi xuống. Chú ý: "Educational Technology" tăng từ 158 lên 6.182 bài nhưng vẫn nằm ở nhóm *dùng ít hơn*. Lý do là hệ thống so **tỷ lệ**: giai đoạn A chỉ có 566 bài, giai đoạn B có tới 63.740 bài.

---

## 4. Danh sách chủ đề: so nhiều chủ đề với nhau

![Danh sách chủ đề](assets/trends/11-danh-sach-chu-de.png)

Trong 328 chủ đề: 67 đang tăng, 19 bão hoà, 51 ổn định, 4 qua đỉnh, 185 đang giảm, 2 chưa đủ dữ liệu.

> **Vì sao nhiều chủ đề giảm thế?** Thị phần giống một chiếc bánh. AI lấy miếng to hơn thì miếng của chủ đề khác nhỏ lại, **dù số bài của họ vẫn có thể tăng**.

### 4.1 Benjamini–Hochberg: chống "ăn may" khi thử quá nhiều

Tung một đồng xu 5 lần ra toàn mặt ngửa là lạ. Nhưng cho 328 người cùng tung thì gần như chắc chắn có người làm được, chỉ nhờ may.

Kiểm định 328 chủ đề cũng vậy. Vì thế trang danh sách nâng tiêu chuẩn lên: đổi **p** thành **q** (p đã điều chỉnh theo số lần thử) rồi mới so với 0,05.

**Ví dụ thật:** *Medical Image Segmentation Techniques*.

![Ví dụ p sát ngưỡng](assets/trends/27-vi-du-pvalue.png)

- Trang chi tiết chỉ xét một chủ đề, p = 0,048 < 0,05 → **Đang giảm** (tin cậy trung bình).
- Trang danh sách xét 328 chủ đề, q ước khoảng 0,057 > 0,05 → **Ổn định**.

Hai trang ghi khác nhau **không phải lỗi**. Đó là dấu hiệu chủ đề này nằm sát ranh giới. (Giá trị q ở đây do người viết ước tính; trang không hiển thị nó.)

### 4.2 Nhóm quy mô và nhãn "Rõ ràng"

Chủ đề nhỏ dễ có %/năm rất lớn. Từ 10 lên 20 bài đã là +100%. Nên hệ thống chia ba nhóm **nhỏ, vừa, lớn** theo tổng số bài và chỉ so trong cùng nhóm.

Trong mỗi nhóm, tính "hàng rào Tukey" (Q1 và Q3 là mốc 25% và 75%):

```
Rào trên = Q3 + 1,5 × (Q3 − Q1)
Rào dưới = Q1 − 1,5 × (Q3 − Q1)
```

Đang tăng và vượt rào trên, hoặc đang giảm và lọt dưới rào dưới, thì được nhãn **Rõ ràng**: nổi bật hẳn so với các chủ đề cùng cỡ.

### 4.3 Từ khoá mới nổi trong phạm vi

![Từ khoá trong phạm vi](assets/trends/12-tu-khoa-trong-pham-vi.png)

So tỷ lệ bài có từ khoá giữa giai đoạn A và B. **Z** càng xa 0, sự thay đổi càng khó là tình cờ. Từ khoá nhiều bài dễ có Z rất lớn, nên Z **không** đo mức tăng mạnh hay yếu.

---

## 5. Dự đoán: chủ đề nào sắp tăng nhanh?

### 5.1 Câu hỏi chính xác

> *Thị phần của chủ đề có tăng nhanh thuộc nhóm **10% chủ đề đứng đầu**, tính từ 2025 đến hết 2027 không?*

Chủ đề phải **vừa** tăng, **vừa** nằm trong 10% tăng nhanh nhất. Chỉ xét chủ đề có từ 100 bài trong năm trước: lần này là 309 chủ đề.

### 5.2 Các mốc năm

| Mốc | Lần chạy này |
|---|---|
| Năm quyết định (Y) | 2026 |
| Mốc so sánh (Y−1) | 2025 |
| Dữ liệu mới nhất được dùng | **30/6/2026** |
| Dự đoán đến | hết 2027 (Y+1) |

Từ **tháng 8** trở đi, năm quyết định là năm nay. Trước tháng 8 thì vẫn là năm trước, vì số liệu nửa đầu năm chưa về đủ.

"Nửa đầu năm" tính từ **2/1 đến 30/6**. Bỏ ngày 1/1 vì những bài chỉ biết năm xuất bản đều bị ghi vào ngày đó.

### 5.3 Mô hình nhìn vào tín hiệu nào?

![Bảng xếp hạng](assets/trends/05-bang-xep-hang.png)

| Tín hiệu | Hỏi gì? | AI trong giáo dục | Trọng số |
|---|---|---|---|
| **Nửa đầu năm** | Thị phần nửa đầu 2026 so với nửa đầu 2025? | +46% | 1,08 (mạnh nhất) |
| **Năm gần nhất** | Thị phần 2025 so với 2024? | +71% | 0,90 |
| **Xu hướng dài hạn** | 5 năm 2021–2025 dốc lên hay xuống? | +109%/năm | 0,77 |
| **Mức quan tâm** | Bài của chủ đề *khác* có nhắc tới nó nhiều hơn không? | +52% | 0,52 |
| **Chủ đề lân cận** | Các chủ đề cùng lĩnh vực con có tăng không? | +15% | 0,04 (rất yếu) |

Trọng số ở đây lấy từ tài liệu thiết kế. Mỗi lần chạy, mô hình học lại nên giá trị có thể xê dịch.

Mô hình còn dùng hai con số phụ: **gia tốc** (nửa đầu năm so với năm gần nhất: đang nhanh lên hay chậm lại) và **quy mô** (số bài năm trước).

Trong ví dụ, +46% nhỏ hơn +71%, tức chủ đề **vẫn tăng nhưng chậm lại**.

### 5.4 Từ tín hiệu ra xác suất

**Bước 1, hồi quy logistic.** Giống chấm điểm hồ sơ: mỗi tín hiệu nhân với trọng số, cộng lại, rồi đổi thành số từ 0 đến 1. Trọng số không do người đặt mà do máy học từ các năm trước. Kết quả là **Điểm mô hình**, dùng để **xếp hạng**.

**Bước 2, hiệu chỉnh.** Điểm thô có thể tự tin quá hoặc rụt rè quá. Hệ thống nhìn lại: *những lần mô hình cho điểm cỡ này, thực tế đúng bao nhiêu phần trăm?* rồi sửa lại. Kết quả là **Xác suất**.

Cách hiệu chỉnh này (isotonic) tạo ra các **bậc thang**. Vì vậy 20 chủ đề cùng ở bậc **74%**. Trong cùng một bậc, **Hạng** và **Điểm mô hình** chỉ là gợi ý nhẹ, không có nghĩa hạng 1 chắc chắn hơn hạng 15 (xem giới hạn ở mục 5.5).

| Xác suất | Nhãn triển vọng | Số chủ đề |
|---|---|---|
| từ 70% | **Khả năng cao** | 21 |
| 40% đến dưới 70% | **Có thể** | 18 |
| dưới 40% | **Khả năng thấp** | còn lại |

> **74% nghĩa là gì?** Trong 100 trường hợp tương tự, khoảng 74 trường hợp xảy ra và **26 trường hợp không**. Đây không phải lời hứa.

### 5.5 Có tin được không? Thi thử trên quá khứ

![Độ tin cậy](assets/trends/04-do-tin-cay.png)

Cách kiểm tra (*walk-forward backtest*): giả vờ đang đứng ở năm 2018, chỉ cho mô hình học những gì đã biết lúc đó, bắt nó đoán, rồi so với thực tế. Lặp lại cho từng năm đến 2024, tổng cộng **7 lần thi**. Mô hình không được xem trước đáp án.

| Chỉ số | Nghĩa đơn giản | Kết quả |
|---|---|---|
| **Precision@20** | Trong 20 chủ đề được xếp đầu, bao nhiêu đúng? | **81%**, khoảng 16/20 |
| **Chọn ngẫu nhiên** | Nhắm mắt chọn thì đúng bao nhiêu? | 10%, khoảng 2/20 |
| **AUC** | Lấy một chủ đề tăng nhanh và một chủ đề không, xác suất mô hình xếp đúng thứ tự (0,5 là đoán mò, 1 là hoàn hảo) | **0,94** |
| **ECE** | Xác suất nói ra lệch thực tế trung bình bao nhiêu? Càng nhỏ càng tốt | 0,049, sau hiệu chỉnh còn **0,026** |
| **Brier** | Trung bình bình phương sai số; càng nhỏ càng tốt (không hiện trên trang) | dùng để kiểm tra nội bộ |

#### So với các cách chọn đơn giản

Mô hình chỉ đáng dùng nếu nó hơn các cách ai cũng tự làm được. Bảng này cho biết trong 20 chủ đề được chọn mỗi năm, bao nhiêu phần trăm thật sự vào nhóm 10% tăng nhanh nhất:

| Cách chọn | Cả 7 năm (2018–2024) | 3 năm gần nhất (2022–2024) |
|---|---|---|
| Chọn ngẫu nhiên | 10% | 10% |
| Chủ đề nhiều bài nhất | 19% | 27% |
| Tăng mạnh nhất nửa đầu năm | 64% | 57% |
| Tăng mạnh nhất năm trước | 69% | 58% |
| Chấm điểm tín hiệu, không dùng máy học | 66% | 58% |
| **Mô hình hiện tại** | **81%** | **72%** |

Mô hình hơn cách đơn giản tốt nhất khoảng 12–13 điểm phần trăm. Trong 7 năm, chưa năm nào nó thua các cách này; năm 2018 và 2024 thì có cách bằng nó.

Số liệu tính ngày 29/12/2026 bằng chính phần kiểm tra của mô hình trong dự án, không hiện trên trang. Script `pnpm --filter backend eval:trends-forecast` in ra bảng này theo từng năm.

#### Giới hạn của dự đoán

- **81% có phần dễ hơn vẻ ngoài.** Câu hỏi tính từ năm trước đến năm sau, nên lúc dự đoán đã biết một phần kết quả. Chỉ tính phần chưa biết thì còn khoảng **65%** (xem mục 11.3).
- **Gần đây khó đoán hơn.** Ba năm 2022–2024 có 60 lượt chọn thì 17 lượt sai. Giai đoạn 2018–2020 có nhiều chủ đề bùng nổ cùng lúc nên dễ đoán hơn.
- **Ít dữ liệu ở nhóm điểm rất cao.** Ba năm gần nhất chỉ có 7 lượt đạt điểm mô hình từ 90% trở lên, nên chưa thể nói chắc nhóm này đúng hơn 74% bao nhiêu.
- **Chưa phân biệt được các chủ đề trong bậc cao nhất.** Ba năm gần nhất, hạng 1–10 đúng 70% và hạng 11–20 đúng 73%, gần như nhau.
- **Dự đoán đà tăng, không giải thích nguyên nhân.** Mô hình khó thấy trước một chủ đề bùng nổ vì sự kiện bất ngờ, khi số bài chưa kịp tăng.
- **Phụ thuộc cách OpenAlex xếp loại bài.** Nếu OpenAlex đổi cách xếp loại, một chủ đề có thể trông như tăng nhanh. Mục 5.6 lọc bớt nhưng không chắc bắt được hết.
- **Tăng nhanh không có nghĩa là đáng nghiên cứu.** Chủ đề tăng nhanh cũng có thể cạnh tranh cao.

Vì vậy hãy coi đây là **công cụ gợi ý chủ đề nên xem trước**, không phải lời khẳng định về tương lai.

### 5.6 Lọc chủ đề có số liệu lạ

![Biến động bất thường](assets/trends/08-bien-dong-bat-thuong.png)

*Diverse Interdisciplinary Research Studies* tăng **+1255%** trong nửa năm. Con số như vậy thường do OpenAlex đổi cách xếp loại bài, chứ không phải giới nghiên cứu đổ xô vào. Hệ thống có hai lớp bảo vệ:

1. **Chặn mức tối đa:** mọi mức tăng hay giảm chỉ được tính tới 4 lần, để một con số quá lớn không lấn át tất cả.
2. **Tách riêng:** chủ đề nhảy vọt từ 2,5 lần trở lên và khác hẳn phần còn lại thì đưa ra khỏi bảng xếp hạng để người đọc tự kiểm tra. Lần này có 3 chủ đề.

### 5.7 Lĩnh vực con nào đang nóng?

![Theo lĩnh vực con](assets/trends/03-linh-vuc-con.png)

- **Dự kiến tăng nhanh** = cộng xác suất của mọi chủ đề trong lĩnh vực đó. Ba chủ đề 70%, 50% và 30% thì dự kiến 1,5 chủ đề.
- **Hệ số** = dự kiến ÷ mức trung bình (10% số chủ đề).

Lĩnh vực Artificial Intelligence có 53 chủ đề, mức trung bình là 5,3, dự kiến 14,3. Hệ số = 14,3 ÷ 5,3 = **×2,70**, tức nóng gấp 2,7 lần trung bình. Hệ số dưới 1 là nguội hơn trung bình.

Lĩnh vực có dưới 8 chủ đề được ẩn bớt, vì mẫu nhỏ dễ cho hệ số ảo.

---

## 6. Gợi ý hướng nghiên cứu

![Hướng nghiên cứu](assets/trends/07-huong-nghien-cuu.png)

Từ dự đoán, hệ thống gợi ý **hướng tìm hiểu ban đầu** theo **ba kiểu**:

| Kiểu | Khi nào xuất hiện? | Ý tưởng |
|---|---|---|
| **Kiểm chứng thực tế** | Nơi khác nhắc tới nhiều (từ +20%) nhưng bản thân chủ đề tăng ít (tối đa 10%) | Nhiều người dùng, ai kiểm chứng? |
| **Tái lập kết quả** | Nửa đầu năm và năm trước đi **ngược hướng**, đều từ 15% | Kết quả có còn đúng không? |
| **Chuyển giao** | Chủ đề đổi mạnh (từ 15%) và khác hàng xóm từ 20 điểm | Có áp dụng sang nơi khác được không? |

> **Hướng tìm hiểu chưa phải câu hỏi nghiên cứu.** Nó được viết dưới dạng câu hỏi để dễ hình dung, nhưng chỉ giúp bạn chọn nơi bắt đầu đọc. Câu hỏi nghiên cứu được chốt sau, trong dự án (xem cuối phần này).

### Độ phủ: đã có nhiều người làm chưa?

```
Độ phủ = số bài có từ khoá của hướng đó ÷ tổng số bài của chủ đề (3 năm gần nhất)
```

Trong ảnh: 491 ÷ 59.474 = **0,8%**, thấp hơn mức giữa **3,1%** của các hướng cùng kiểu. Chủ đề lại đang lên, nên có nhãn **"Đang lên, ít bài phủ — nên xem trước"**.

**Ít bài cũng có thể vì kiểu đó không hợp với chủ đề.** Vì vậy hệ thống đếm thêm số bài nêu đúng kiểu đó **ngay trong tiêu đề**, tính cả năm dự đoán. Nếu không có bài nào thì nhãn đổi thành **"Chưa thấy bài cùng kiểu — kiểm tra xem có hợp chủ đề không"**. Ảnh trên chụp trước khi có nhãn này, nên hướng trong ảnh có thể nhận nhãn mới sau khi đếm lại. Bấm **Vì sao?** để xem từ khoá đã tìm.

> Đây chỉ là gợi ý **nên xem cái gì trước**. Đếm bằng từ khoá có thể bỏ sót bài dùng cách gọi khác. Muốn biết có phải khoảng trống thật không, hãy chạy Phân tích khoảng trống.

### Bấm "Phát triển" thì chuyện gì xảy ra?

Hệ thống tạo một **hồ sơ nháp** và hiện ngay **hướng mẫu**. Đây là câu viết sẵn, chỉ thay tên chủ đề vào. Sau đó Bước 1 gồm hai việc nối nhau:

| Việc | Ai làm? | Chi phí |
|---|---|---|
| Chọn **bài báo khởi đầu** | Quy tắc cố định, không dùng AI | Miễn phí |
| **Gợi ý hướng theo chủ đề** | AI viết, hệ thống kiểm tra | 5 credit |

Mở từ một hướng gợi ý thì chỉ dùng một kiểu. Mở từ một chủ đề thì có cả ba kiểu ở bảng trên.

![Bước 1 với hướng mẫu](assets/trends/28-buoc-1-cau-hoi-mau.png)

Thẻ có nhãn **Mẫu** là câu viết sẵn. Nút **Gợi ý hướng theo chủ đề (5 credit)** ở trên mới gọi AI.

### Bài báo khởi đầu được chọn thế nào?

Mỗi hồ sơ có **6 bài**, chia theo vai trò:

| Nhãn trên trang | Số bài | Là bài gì? | AI có đọc không? |
|---|---|---|---|
| **Tổng quan** | 1 | Bài tóm lược cả chủ đề, để bạn đọc trước | Không |
| **Tiêu biểu của chủ đề** | 2 | Bài được trích dẫn nhiều nhất trong 3 năm | Có |
| **Mới** | 1 | Bài được trích dẫn nhiều nhất trong khoảng 1 năm rưỡi gần đây | Có |
| **Tên của kiểu** (nhãn xanh) | 2 | Bài đã làm đúng kiểu hướng đó | Có |

Vì sao cần cả bốn loại? Bài tiêu biểu cho biết chủ đề đang xoay quanh điều gì, bài mới cho biết gần đây có gì thay đổi, bài đúng kiểu cho biết người khác đã làm hướng đó ra sao, còn bài tổng quan giúp bạn nắm toàn cảnh.

**Lớp 1: điều kiện bắt buộc.** Thiếu một điều kiện là bị loại.

| Tiêu chí | Yêu cầu |
|---|---|
| Chủ đề | Là **chủ đề chính** của bài, không phải chủ đề phụ |
| Thời gian | Tiêu biểu và đúng kiểu: 3 năm gần nhất (dự đoán năm 2026 thì là 2024–2026). Mới: từ 01/07/2025. Tổng quan: 5 năm gần nhất |
| Loại bài | Bài tạp chí, bài hội nghị hoặc bản thảo công bố sớm (preprint). Riêng bài tổng quan nhận thêm loại "review" |
| Ngôn ngữ | Tiếng Anh |
| Tóm tắt | Có, và dài ít nhất 250 ký tự |
| Tiêu đề | Bài tổng quan phải có **dạng rõ ràng** như "A survey of…" hoặc "…: a review". Chỉ có chữ "survey" thì chưa đủ, vì chữ này còn nghĩa là phiếu khảo sát. Các bài còn lại không được có những từ này |
| Trùng lặp | Hai bản của cùng một bài chỉ giữ một |

**Lớp 2: xếp hạng trong từng loại.** Mỗi lượt tìm lấy 50 bài đầu.

- **Tiêu biểu và Mới:** xếp theo **số trích dẫn**. Ưu tiên bài mà OpenAlex chấm **độ khớp chủ đề từ 0,8** (thang 0–1). Bài nổi tiếng nhưng hơi lệch đề chỉ được dùng khi không còn bài nào khớp hơn.
- **Đúng kiểu:** xếp theo **độ liên quan** do OpenAlex tính. Bài cần ít nhất 5 trích dẫn và **tiêu đề phải có một trong các từ khoá** sau:

| Kiểu | Từ khoá |
|---|---|
| Kiểm chứng thực tế | real-world deployment, real-world evaluation, in the wild, field study, field trial, field experiment, randomized controlled trial, clinical validation |
| Tái lập kết quả | reproducibility, replicability, replication study, conceptual replication, reproducible evaluation, re-evaluation |
| Chuyển giao | cross-dataset, domain shift, distribution shift, out-of-distribution, domain generalization, cross-domain generalization, domain adaptation, cross-lingual transfer |

- **Tổng quan:** không lấy ngay bài nhiều trích dẫn nhất, vì bài đó thường chỉ nói về một vấn đề hẹp. Hệ thống xét các bài được trích dẫn khá (ít nhất 3 trích dẫn và bằng 20% bài cao nhất), rồi chọn bài có tiêu đề dùng **những từ phổ biến nhất của chủ đề**. Ví dụ với chủ đề về mô hình ngôn ngữ lớn, "A Survey of Large Language Models" được chọn thay vì một bài tổng quan chỉ về lỗi bịa thông tin.

**Lớp 3: lấp chỗ trống.** Không tìm được bài đúng kiểu hoặc bài mới thì thay bằng bài tiêu biểu. Bài nào không dùng được thì bài kế tiếp trong danh sách thay vào. Chủ đề không có bài tổng quan đạt yêu cầu thì chỗ đó bỏ trống.

Mở từ **một hướng** thì 2 bài đúng kiểu thuộc cùng một kiểu. Mở từ **một chủ đề** thì 2 bài thuộc hai kiểu khác nhau.

**Mở từ một hướng:** đủ cả bốn loại. Kiểu "Chuyển giao" trên trang ghi là *Chuyển sang bộ dữ liệu khác*.

![Bài khởi đầu khi mở từ một hướng](assets/trends/29-bai-khoi-dau-tu-huong.png)

Hai bài cuối có "Domain Adaptation" ngay trong tiêu đề. Chúng chỉ có 18 và 6 trích dẫn nhưng vẫn được chọn, vì có chỗ dành riêng cho bài đúng kiểu.

**Mở từ một chủ đề:** chủ đề này chỉ tìm được 1 bài đúng kiểu ("Field Study"), nên chỗ còn lại là bài tiêu biểu thứ ba.

![Bài khởi đầu khi mở từ một chủ đề](assets/trends/30-bai-khoi-dau-tu-chu-de.png)

Dòng "5 bài chọn từ 57.858 bài" không tính bài tổng quan, vì bài đó được tìm riêng.

### Các bài này luôn lấy từ OpenAlex à?

Gần như vậy. Hệ thống luôn ưu tiên OpenAlex, vì kho của hệ thống chỉ chứa một phần bài báo và phần Dự đoán cũng đếm bài trên OpenAlex.

| Trường hợp | Bài lấy từ đâu |
|---|---|
| Bình thường | Tìm trên OpenAlex |
| Cùng chủ đề, cùng kiểu và cùng năm dự đoán đã được tìm trong 7 ngày qua | Dùng lại danh sách OpenAlex đã lưu |
| OpenAlex lỗi, hết lượt trong ngày hoặc không có bài dùng được | Tối đa 5 bài **cùng chủ đề chính** trong kho của hệ thống, ưu tiên bài được trích dẫn nhiều. Các bài này không có nhãn vai trò |
| Kho cũng không có | Báo chưa lấy được bài và cho bấm thử lại |

OpenAlex quyết định *chọn bài nào*. Bài nào kho đã có thì dùng luôn, chưa có thì mới nhập về. Dòng chữ ở mục "Bài báo khởi đầu" trên trang cho biết bài đến từ nguồn nào.

### AI gợi ý hướng thế nào?

1. **AI nhận:** tối đa 5 bài (tiêu đề và tóm tắt, không phải toàn văn), hướng mẫu và số liệu dự đoán. **Không nhận bài tổng quan**, vì hướng cần dựa vào phương pháp và dữ liệu của một nghiên cứu cụ thể.
2. **AI viết 3 hướng hẹp hơn hướng mẫu.** Mỗi hướng phải nêu phương pháp, dữ liệu hoặc bối cảnh cụ thể lấy từ các bài.
3. **Hệ thống kiểm tra** và loại hướng vi phạm:
   - Phải dẫn ít nhất một bài và **chép nguyên văn** một đoạn. Hệ thống dò xem đoạn đó có thật trong bài không.
   - Không được nói "chưa ai làm" hay "khoảng trống nghiên cứu".
   - Nếu dẫn một bài đã làm đúng kiểu đó, phải nói hướng này khác bài đó ở điểm nào.
4. **Cần ít nhất 2 hướng đạt.** Nếu không đủ, AI viết lại một lần. Vẫn không đủ thì **hoàn credit**. Kết quả có sẵn trong bộ nhớ đệm cũng được hoàn credit.
5. **Tìm thêm tối đa 3 bài gần nhất** cho mỗi hướng, để bạn xem đã có ai làm gần giống chưa. Từ khoá càng hiếm càng quan trọng: tên riêng như "MDPFuzz" nặng hơn từ phổ biến như "independent". Bài khớp quá ít thì bỏ, nên có hướng chỉ hiện 1–2 bài hoặc không có bài nào.

![Hướng AI gợi ý và phần căn cứ](assets/trends/31-cau-hoi-ai-can-cu.png)

Mở mục **Căn cứ** của một hướng AI sẽ thấy đoạn trích nguyên văn, điểm khác với bài đã có (chỉ một số hướng có phần này) và các bài gần nhất. Trong ảnh, hướng về dạy kỹ thuật nhắc lệnh có 3 bài gần nhất cùng đề tài. Danh sách này tìm theo từ khoá nên đôi khi vẫn lẫn một bài không liên quan, bạn cần đọc lại trước khi chọn.

Riêng phần "Vì sao lúc này": nếu dùng số ngoài dữ liệu dự đoán hoặc nói quá chắc chắn thì chỉ phần đó bị bỏ, hướng vẫn giữ. Bấm **Gợi ý lại** thì AI phải viết hướng khác các hướng AI đang có trong hồ sơ.

Bạn có thể thêm bài từ mục "Bài gần nhất", tối đa 10 bài mỗi hồ sơ, nhưng AI chỉ đọc 5 bài đầu, không tính bài tổng quan.

### Khi nào mới có câu hỏi nghiên cứu?

Trong dự án, sau khi đã đọc bài. Khi tạo dự án, hướng bạn chọn được ghi vào phần **giới thiệu**, còn mục câu hỏi nghiên cứu để trống:

![Dự án chưa có câu hỏi nghiên cứu](assets/trends/32-chua-co-cau-hoi.png)

| Bước | Việc |
|---|---|
| 1 | Tìm thêm bài và sàng lọc. AI hỗ trợ sàng lọc dựa vào hướng ban đầu |
| 2 | Chạy **phân tích khoảng trống** trên ít nhất 2 bài đã đưa vào, rồi kiểm tra bằng chứng |
| 3 | Chọn một khoảng trống được nhóm ủng hộ để biến nó thành **câu hỏi nghiên cứu** |

Vì sao không chốt ngay ở Bước 1? AI lúc đó mới đọc tiêu đề và tóm tắt của 5 bài, chưa đủ để kết luận. Nếu chốt sớm, câu hỏi dễ phiến diện và mâu thuẫn với khoảng trống tìm được sau này.

Phân tích khoảng trống chỉ ra hướng khác thì sao? Không sao cả. Bạn chốt câu hỏi theo bằng chứng mới, rồi hệ thống nhắc xem lại tên, giới thiệu và phạm vi của dự án. Các bài đã sàng lọc giữ nguyên kết quả. Nếu đã có sẵn câu hỏi, bạn cũng có thể tự viết ngay.

### Giới hạn của Bước 1

- **6 bài chỉ là điểm bắt đầu để đọc**, chưa đại diện cho cả chủ đề.
- **Xếp theo trích dẫn có lợi cho bài cũ hơn.** Chỗ dành cho bài "Mới" chỉ giảm bớt điểm này.
- **Nhiều chủ đề không có bài đúng kiểu.** Thử 18 chủ đề, hướng "Chuyển giao" chỉ tìm được ở 5 chủ đề. Tiêu đề có thể dùng từ khác, nên điều này chưa có nghĩa là chưa ai làm.
- **Chủ đề ít bài có thể nhận bài tổng quan hẹp hoặc lệch đề.**
- **Không xét** uy tín tạp chí, tác giả hay chất lượng bên trong bài.
- **Đoạn trích có thật không đảm bảo AI hiểu đúng bài.** Bạn vẫn cần đọc lại.
- **Chưa xác nhận có khoảng trống nghiên cứu.** Việc đó làm sau, trong dự án.

---

## 7. Tín hiệu sớm từ từ khoá

![Cách chọn tín hiệu](assets/trends/09-cach-chon-tin-hieu.png)

Một chủ đề mất nhiều năm mới lớn. Từ khoá thì xuất hiện sớm hơn. Phần này so **3 năm gần đây (2023–2025)** với **7 năm trước đó (2016–2022)**.

Từ khoá phải qua cả ba cửa:

1. Có ít nhất **20 bài** gần đây, để không phải chuyện lẻ tẻ.
2. **Độ mới từ 70%**: ít nhất 70% số bài có từ đó nằm ở 3 năm gần đây.
3. Tăng **có ý nghĩa thống kê** (z > 0 và q < 0,05).

Lần này thử 200 từ, **27 từ đạt**.

![Bảng từ khoá](assets/trends/10-tu-khoa-moi-noi.png)

### Đọc một dòng: YOLOv8

- **9 → 8.592:** trước có 9 bài, gần đây có 8.592 bài.
- **Độ mới 100%:** 8.592 ÷ (9 + 8.592) ≈ 99,9%, làm tròn thành 100%.
- **Log tỉ số chênh +7,26:** đo **mức tăng mạnh cỡ nào**, đã tính đến việc hai giai đoạn có số bài khác nhau. Số 0 là không đổi, dương là tăng. +7,26 tương đương gấp khoảng 1.400 lần.
- **z = 22,37 và q < 0,001:** gần như không thể là tình cờ.

> **Log tỉ số chênh** trả lời "tăng mạnh cỡ nào", **z** trả lời "chắc chắn cỡ nào". *Large language models* có z cao nhất trong ảnh (150,74) vì có rất nhiều bài, nhưng YOLOv8 tăng mạnh hơn nên đứng trên.

Đây là tín hiệu, **không phải dự báo**: từ khoá nổi hôm nay vẫn có thể tắt vào năm sau.

---

## 8. So sánh chủ đề

Chọn từ 2 đến 5 chủ đề để đặt cạnh nhau.

![Thẻ so sánh](assets/trends/24-so-sanh-the.png)

![Biểu đồ so sánh](assets/trends/25-so-sanh-bieu-do.png)

![Bảng so sánh](assets/trends/26-so-sanh-bang.png)

Ba chủ đề này cho thấy vì sao không nên chỉ nhìn số bài:

| Chủ đề | Tổng số bài | Kết luận | Thay đổi | PP(top 10%) |
|---|---|---|---|---|
| AI in Education | 122.027 | Đang tăng | +62,7%/năm | 19,9% |
| Blockchain | **125.336** | Bão hoà | +16,5%/năm | 15,0% |
| Peer-to-Peer | 10.371 | Đang giảm | −34,4%/năm | 4,5% |

Blockchain **nhiều bài nhất** nhưng đã chững lại.

Hai điều cần để ý:

- Biểu đồ này vẽ **số bài** và **có cả năm 2026 chưa trọn**, nên điểm cuối còn có thể tăng thêm. Kết luận trong bảng thì chỉ dùng năm đã trọn.
- Dòng "Khuyến nghị" được ghép theo **luật cố định**: chủ đề tăng mạnh nhất, đối chiếu với chủ đề được trích dẫn tốt nhất. Không phải AI viết.

---

## 9. AI làm gì ở trang này?

**AI không tính con số nào và không quyết định kết quả.** Nó chỉ viết lời giải thích cho những con số đã tính xong, và gợi ý hướng tìm hiểu khi bạn yêu cầu (xem mục 6).

![AI giải thích](assets/trends/06-ai-giai-thich.png)

Ngoài phần giải thích từng chủ đề như trên, AI còn viết "Bức tranh chung":

![Bức tranh chung](assets/trends/02-buc-tranh-chung.png)

Các rào chắn:

- Lời giải thích chứa **con số không có trong dữ liệu** sẽ bị loại.
- Những từ khẳng định chắc chắn quá mức cũng bị loại.
- Xác suất và nhãn triển vọng luôn lấy từ mô hình, AI không sửa được.
- **"Nguyên nhân có thể"** được ghi rõ là *giả thuyết chưa kiểm chứng*. Các con số cho biết chủ đề tăng, không cho biết **vì sao** tăng.

### Theo dõi chủ đề

Bấm **Theo dõi chủ đề** thì hệ thống ghi nhớ kết luận hiện tại, kiểm tra lại hằng ngày và chỉ báo khi **kết luận đổi**, ví dụ từ Đang tăng sang Bão hoà. Riêng dự đoán được tính lại mỗi tuần, vào thứ Hai.

---

## 10. Giới hạn cần nhớ

1. **Thị phần giảm không có nghĩa là ít bài đi.** Có thể chỉ vì chủ đề khác lớn nhanh hơn.
2. **Nhiều bài không có nghĩa là quan trọng.** Hệ thống đếm bài, không chấm chất lượng.
3. **OpenAlex tự động xếp chủ đề** và có thể xếp sai.
4. **Các năm liên tiếp thường giống nhau.** Mann–Kendall giả định chúng độc lập, nên p có thể trông đẹp hơn thực tế.
5. **Một số ngưỡng là quy ước của dự án**: 2%/năm, 85% và 50% mức đỉnh, 70% và 40% xác suất. Chúng hợp lý nhưng không phải chuẩn quốc tế.
6. **Dữ liệu gần đây còn được bổ sung**, nên con số có thể thay đổi nhẹ.
7. **Kết quả thi thử hơi lạc quan.** Nó dùng dữ liệu OpenAlex của hôm nay, đầy đủ hơn dữ liệu có thật vào lúc đó.
8. **Dự đoán học từ quá khứ.** Một cú sốc như ChatGPT hay COVID thì không mô hình nào biết trước.

---

## 11. Câu hỏi hay gặp

> Các số ghi "thử nghiệm 28/12/2026" đến từ script chạy riêng trên dữ liệu OpenAlex, **không hiện trên trang và script chưa nằm trong dự án**. Dữ liệu quá khứ trong thử nghiệm đã về đủ, nên kết quả thực tế có thể thấp hơn một chút.

### 11.1 Về dữ liệu

**"Mỗi bài chỉ tính cho một chủ đề chính" nghĩa là gì?**

Một bài thường nói về nhiều chủ đề, nhưng khi đếm chỉ tính cho **chủ đề khớp nhất** do OpenAlex chọn (`primary_topic`). Ví dụ bài "Dùng ChatGPT để chấm bài lập trình của sinh viên" (mức khớp là số minh hoạ):

| Chủ đề | Mức khớp | Có được tính không? |
|---|---|---|
| AI in Education | 0,98 | **Có**, đây là chủ đề chính |
| Teaching and Learning Programming | 0,90 | Không |
| Topic Modeling | 0,75 | Không |

Nhờ vậy thị phần các chủ đề cộng lại đúng 100%. Nếu tính cho cả ba, 100 bài sẽ thành 300 lượt và "thị phần" không còn nghĩa. Giống như sinh viên có thể học ghép nhiều lớp nhưng khi đếm sĩ số toàn trường chỉ được đếm một lần.

Mặt trái: bài nằm giữa hai chủ đề chỉ được ghi cho một bên, và nếu OpenAlex chọn sai thì số đếm sai theo. Chủ đề phụ vẫn được dùng cho tín hiệu **Mức quan tâm** ở phần Dự đoán, tính riêng và không cộng vào thị phần.

**Vì sao tổng số bài ở hai trang lệch nhau một chút?**

Ví dụ AI in Education là 123.441 ở trang danh sách và 122.027 ở trang chi tiết. Mỗi truy vấn tới OpenAlex được lưu tạm 7 ngày riêng, nên nhiều khả năng hai trang lấy số ở hai thời điểm khác nhau. Nguyên nhân này chưa được kiểm chứng riêng.

**Vì sao tổng số bài là 122.027 mà bước 1 chỉ dùng 64.306?**

Con số đầu tính cả năm 2026. Bước 1 chỉ dùng năm đã trọn (2011–2025).

### 11.2 Về kết luận tăng hay giảm

**Đã gần hết năm 2026, kết luận chỉ dùng 2011–2025 có còn chính xác không?**

Vẫn đúng cho giai đoạn 2011–2025, nhưng cuối năm thì hơi cũ. Thử nghiệm 28/12/2026: đứng ở cuối mỗi năm 2018–2025, so nhãn của từng cách với nhãn khi năm đó đã trọn, trên 348 chủ đề.

| Cách tính | Khớp với nhãn khi năm đã trọn |
|---|---|
| Hiện tại, chỉ dùng năm đã trọn | 87% |
| Thêm nửa đầu năm | 95% |
| Thêm đến hết tháng 10 | 96,5% |

Cách hiện tại không lần nào ngược hẳn chiều (nói "tăng" mà thực ra "giảm", hoặc ngược lại). Nhãn chỉ lệch sang nhãn gần đó, ví dụ Ổn định thành Đang giảm. Nếu thêm nửa đầu 2026 ngay lúc này thì 60 trên 348 chủ đề (khoảng 17%) đổi nhãn.

**Vậy sao không thêm luôn nửa đầu năm vào kết luận?**

- **Nửa năm không phải một năm trọn.** Thị phần nửa đầu năm thường lệch khoảng 6% so với cả năm. Trộn vào thì các điểm trên biểu đồ không còn cùng loại.
- **Phần Dự đoán đã dùng nửa đầu năm** để bắt cái mới. Kết luận thì cần sự chắc chắn.
- **Trang tự cập nhật.** Từ 1/1/2027, code coi 2026 là năm đã trọn và chuyển sang 2012–2026. Một số bài cuối 2026 có thể chưa về đủ, nên nhãn đầu năm có thể còn đổi nhẹ.

Hướng cải tiến, **chưa làm**: giữ kết luận chính và thêm dòng "Tạm tính" có dùng nửa đầu năm khi hai nhãn khác nhau.

**Một chủ đề "Đang giảm" mà dự đoán lại "Khả năng cao", có mâu thuẫn không?**

Không. Kết luận nhìn cả 15 năm, còn dự đoán chủ yếu nhìn 1–2 năm gần đây. Chủ đề có thể giảm lâu dài rồi mới bật lên lại.

### 11.3 Về dự đoán

**Vì sao đã cuối năm 2026 mà chỉ dùng dữ liệu đến 30/6?**

Để mọi năm được so công bằng: nửa đầu năm nay với nửa đầu năm trước. Dữ liệu cuối năm thường chưa về đủ, dùng sớm dễ tưởng là chủ đề đang giảm. Thử nghiệm 28/12/2026 trên các năm 2018–2024 cho thấy lấy đến 31/10 thì Precision@20 tăng từ 81% lên 87%, nhưng 18 trong 20 chủ đề đứng đầu năm 2026 vẫn giữ nguyên. Nhóm quyết định **giữ mốc giữa năm**.

**Chạy ngày 15/7/2026 thì Y = 2025. Sao chỉ dùng nửa đầu 2025 khi cả năm 2025 đã đủ?**

Vì **lúc dự đoán phải dùng đúng loại số đã dùng lúc học**. Khi Y = 2025, mô hình so:

| Tín hiệu | So sánh |
|---|---|
| Nửa đầu năm | nửa đầu 2025 với nửa đầu 2024 |
| Năm gần nhất | cả năm 2024 với cả năm 2023 |
| Xu hướng dài hạn | 2020–2024 |

Trọng số của "Nửa đầu năm" được học từ tăng trưởng 6 tháng. Đưa số cả năm vào ô đó giống như luyện thi bằng đề 60 phút rồi đi thi đề 120 phút. Muốn dùng cả năm thì phải huấn luyện lại bằng số cả năm.

Còn nửa đầu 2026 thì ngày 15/7 vừa mới kết thúc, OpenAlex còn đang bổ sung bài, nên code đợi đến tháng 8 mới chuyển sang Y = 2026.

Đây là **một giới hạn có thật**: chạy từ tháng 1 đến tháng 7 thì nửa cuối năm Y bị bỏ qua dù số liệu đã có.

**Có nên làm hai mô hình, một cho nửa năm và một cho cả năm?**

Khuyến nghị là **không**. Thử nghiệm 28/12/2026 trên các năm 2018–2024:

| Precision@20 | Mô hình nửa đầu năm (đang dùng) | Mô hình cả năm |
|---|---|---|
| Câu hỏi trên trang (Y−1 → Y+1) | 81% | 90% |
| Chỉ phần chưa biết (Y → Y+1) | 65% | 61% |

Con số 90% cao hơn phần lớn vì lúc đó đã biết trọn đoạn Y−1 → Y, tức là nửa đáp án. Với phần tương lai thật sự, hai mô hình ngang nhau: chênh 65% và 61% chỉ là khoảng 6 trong 140 lượt chọn, còn AUC thì mô hình cả năm nhỉnh hơn một chút (0,87 so với 0,85). Thêm mô hình thứ hai còn làm thứ hạng nhảy vào tháng 1 và tháng 8 do đổi mô hình, không phải do xu hướng đổi.

**81% có phải là đoán đúng tương lai 81% không?**

Chưa hẳn. Câu hỏi tính từ 2025 đến 2027, mà lúc dự đoán thì một phần 2026 đã biết. Nếu chỉ chấm phần **hoàn toàn chưa biết** (Y → Y+1) thì còn khoảng **65%**. Vẫn cao hơn nhiều so với 10% khi chọn ngẫu nhiên.

### 11.4 Trả lời hội đồng

**Hỏi: Năm đã có đủ dữ liệu, sao dự đoán chỉ dùng đến 30/6?**

> Mô hình học từ tăng trưởng nửa đầu năm, nên khi dự đoán cũng phải dùng đúng loại số đó để nhất quán. Chúng em đã thử phiên bản dùng cả năm. Với phần tương lai chưa biết, nó không tốt hơn rõ: Precision@20 là 61% so với 65%, AUC là 0,87 so với 0,85. Vì vậy chúng em chọn một mô hình đơn giản, dễ kiểm chứng, và ghi rõ mốc dữ liệu trên trang.

**Hỏi: Độ chính xác 81% có bị thổi phồng không?**

> 81% là cho câu hỏi hiển thị trên trang, tính từ năm trước đến hết năm sau, nên một phần kết quả đã lộ ra lúc dự đoán. Nếu chỉ tính phần hoàn toàn chưa biết thì còn khoảng 65%, vẫn cao hơn nhiều so với 10% khi chọn ngẫu nhiên.

**Hỏi: Mô hình có hơn cách đoán đơn giản không?**

> Có. Trên 7 năm kiểm tra, mô hình đúng 81%, còn cách đơn giản tốt nhất là chọn chủ đề tăng mạnh nhất năm trước chỉ đúng 69%. Ba năm gần nhất là 72% so với 58%. Chúng em không khẳng định chắc chắn tương lai: hệ thống chỉ gợi ý chủ đề nên xem trước, và người dùng vẫn là người quyết định.

**Hỏi: Kết luận tăng hay giảm bỏ qua năm hiện tại thì có lỗi thời không?**

> Kiểm định thống kê cần các năm cùng loại, nên chúng em chỉ dùng năm đã trọn. Chúng em đã đo: nhãn hiện tại khớp 87% với nhãn khi có thêm năm mới, và trong 8 năm thử không lần nào ngược hẳn chiều. Phần Dự đoán dùng dữ liệu nửa đầu năm để bù cho độ trễ này.

**Hỏi: Mô hình có chứng minh được khoảng trống nghiên cứu không?**

> Không. Trang Trends chỉ cho biết chủ đề nào đáng xem trước. Khoảng trống phải được xác nhận bằng bài báo thật ở phần Phân tích khoảng trống.

**Hỏi: Các bài khởi đầu do AI chọn à? Dựa vào đâu?**

> Không, AI không tham gia chọn. Hệ thống tìm trên OpenAlex theo quy tắc cố định: 1 bài tổng quan, 2 bài tiêu biểu, 1 bài mới và 2 bài đã làm đúng kiểu hướng đó. Thiếu loại nào thì bài tiêu biểu thay vào. Chạy lại với cùng dữ liệu thì ra cùng danh sách.

**Hỏi: Sao Bước 1 không cho ra luôn câu hỏi nghiên cứu?**

> Vì lúc đó AI mới đọc tiêu đề và tóm tắt của 5 bài. Xu hướng chỉ giúp khoanh vùng và gợi ý hướng để bắt đầu. Câu hỏi nghiên cứu được chốt trong dự án, dựa trên phân tích khoảng trống từ các bài đã đọc.

**Hỏi: Làm sao biết AI không bịa ra hướng gợi ý?**

> AI chỉ được viết từ các bài khởi đầu và phải chép nguyên văn đoạn làm căn cứ. Hệ thống dò lại đoạn đó trong bài, không thấy thì loại hướng đó. Kiểm tra này chứng minh đoạn trích có thật, chưa chứng minh AI hiểu đúng bài, nên người dùng vẫn phải đọc lại.

### 11.5 Chọn đề tài thì nên xem gì?

1. Tab **Dự đoán**: tìm chủ đề hạng cao, không nằm trong nhóm bất thường.
2. Trang **chi tiết**: xem kết luận và hình dạng đường thị phần.
3. **Hướng nghiên cứu**: ưu tiên hướng "Đang lên, ít bài phủ".
4. **Phân tích khoảng trống**: xác nhận bằng bài báo thật.

---

## 12. Bảng tra nhanh thuật ngữ

| Từ | Nghĩa ngắn nhất |
|---|---|
| Thị phần | Chủ đề chiếm bao nhiêu % số bài của ngành |
| Điểm phần trăm | Hiệu của hai con số % |
| Trung vị | Số đứng giữa khi xếp thứ tự |
| Mann–Kendall | Đếm cặp năm tăng và cặp năm giảm |
| p | Khả năng tình cờ thấy dữ liệu nghiêng như vậy nếu không có xu hướng |
| q (Benjamini–Hochberg) | p đã điều chỉnh vì thử nhiều chủ đề cùng lúc |
| Độ dốc Sen (Theil–Sen) | Tốc độ thay đổi điển hình mỗi năm |
| Khoảng tin cậy 95% | Khoảng hợp lý chứa giá trị thật |
| Phần dư | Thực tế trừ đường xu hướng |
| MAD | Mức lệch thông thường |
| Hàng rào Tukey | Ranh giới giữa bình thường và nổi bật |
| PP(top 10%) | Tỷ lệ bài thuộc nhóm trích dẫn cao nhất thế giới |
| Tỉ số chênh (log) | Từ khoá tăng mạnh cỡ nào |
| z | Thay đổi chắc chắn cỡ nào |
| Hồi quy logistic | Cộng điểm các tín hiệu rồi đổi thành xác suất |
| Hiệu chỉnh isotonic | Sửa xác suất cho khớp thực tế, tạo thành bậc thang |
| Backtest | Thi thử trên quá khứ |
| Precision@20 | Tỷ lệ đúng trong 20 chủ đề đứng đầu |
| AUC | Khả năng xếp đúng thứ tự |
| ECE, Brier | Xác suất nói ra lệch thực tế bao nhiêu |
| Hệ số (lĩnh vực con) | Nóng gấp mấy lần trung bình |
| Độ phủ | Hướng này đã có bao nhiêu % bài làm |
| Bài khởi đầu | 6 bài hệ thống chọn để bắt đầu đọc. AI dùng 5 bài trong đó, trừ bài tổng quan |
| Hướng tìm hiểu ban đầu | Điều nên tìm hiểu trước, viết dưới dạng câu hỏi. Chưa phải câu hỏi nghiên cứu |

---

### Muốn xem code?

Đường dẫn tính từ `apps/backend/src/modules/trends/`:

| Phần | File |
|---|---|
| Mann–Kendall, độ dốc Sen, Benjamini–Hochberg | `trend.statistics.ts` |
| Chọn nhãn kết luận | `trend.verdict.ts` |
| Các bước 1–4 | `trend.eda.ts`, `trend.descriptive.ts`, `trend.outliers.ts` |
| Nhóm quy mô, nhãn "Rõ ràng" | `trend.cross-topic.ts` |
| Từ khoá, tín hiệu sớm | `trend.keywords.ts`, `trend.emerging.ts` |
| Mô hình dự đoán, thi thử | `trend.forecast.ts`, `trend-forecast.engine.ts` |
| Hướng nghiên cứu, độ phủ | `trend-forecast-research.ts`, `trend-forecast-coverage.ts` |
| Chọn bài khởi đầu | `../research-briefs/research-brief-seeds.rules.ts` |
| Gợi ý và kiểm tra hướng | `../research-briefs/research-brief.prompt.ts` |
| Lời giải thích của AI | `trend-explain.prompt.ts` |
| Theo dõi chủ đề | `trend-follow.service.ts` |
