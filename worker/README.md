# Deploy kho từ vựng chung

## 1. Tạo GitHub token
Tạo Fine-grained Personal Access Token tại GitHub, chỉ cấp quyền **Contents: Read and write** cho repository \`dohuonggiang2035-cloud/tiengduc\`. Không đưa token vào HTML, JavaScript phía trình duyệt hoặc commit lên GitHub.

## 2. Deploy Cloudflare Worker
Cài Node.js, sau đó mở terminal trong thư mục \`worker\`:

\`\`\`bash
npm install
npx wrangler login
npx wrangler secret put GITHUB_TOKEN
npx wrangler secret put ADMIN_PASSWORD
npx wrangler deploy
\`\`\`

Khi được hỏi, nhập GitHub token và một mật khẩu quản trị dài, riêng biệt. Không dùng lại mật khẩu GitHub.

## 3. Mở trang upload
Mở:
https://dohuonggiang2035-cloud.github.io/tiengduc/admin.html

Nhập địa chỉ Worker được in ra sau lệnh deploy, mật khẩu quản trị và chọn file.

## 4. Định dạng nội dung
TXT/Markdown/DOCX/PDF: mỗi dòng một mục theo mẫu:

\`\`\`text
# Nhà cửa
die Wohnung, -en | căn hộ | Meine Wohnung ist klein.
der Tisch, -e | cái bàn | Das Buch liegt auf dem Tisch.
\`\`\`

CSV/Excel: có thể dùng cột German/Wort, Vietnamese/Meaning, Example và Topic. Nếu không có tiêu đề, thứ tự cột là từ tiếng Đức, nghĩa tiếng Việt, ví dụ, chủ đề.

PDF scan dạng ảnh cần OCR trước khi upload; Worker hiện trích xuất văn bản có sẵn trong PDF, không tự OCR ảnh.

## Bảo mật và giới hạn
- Worker kiểm tra mật khẩu trước khi nhận file.
- GitHub Token chỉ lưu dưới dạng Worker secret.
- Giới hạn file 8 MB.
- Từ trùng (so sánh theo từ tiếng Đức) được bỏ qua.
- Không chia sẻ trang admin cùng mật khẩu quản trị cho người khác.
