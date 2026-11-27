# Security Policy / 安全策略

## Supported versions / 支持的版本

| Version | Supported |
| :-- | :-: |
| 0.1.x (latest) | ✅ |
| < 0.1 | ❌ |

## Reporting a vulnerability / 报告漏洞

请**不要**在公开 Issue 中披露漏洞。使用 GitHub 的
[Private vulnerability reporting](https://github.com/Qiuizi/DeepUnpack/security/advisories/new) 私下提交，
附上版本、复现步骤和（如有）最小样例压缩包，**不要附带真实密码**。我们会在 7 天内回复。

Please **do not** open public issues for vulnerabilities. Report privately via
[GitHub private vulnerability reporting](https://github.com/Qiuizi/DeepUnpack/security/advisories/new)
with the version, reproduction steps and, if possible, a minimal sample archive (no real passwords).
We aim to respond within 7 days.

## Security design / 安全设计

- **100% local / 全部本地**：不联网、无遥测；所有解压、预览、重命名都在本机完成。
- **Password book / 密码本**：Windows 下使用 DPAPI（`CryptProtectData`，当前用户作用域 + 应用熵）加密保存在
  `%APPDATA%\com.qiuizi.deepunpack\passwords.dpapi`；旧版明文文件迁移成功并校验后即删除。
- **Extraction guards / 解压防护**：路径穿越条目直接拒绝、解出的符号链接被移除、最大递归深度与累计体积上限防压缩炸弹、
  解压前检查磁盘剩余空间、内容指纹防自引用死循环；**原始压缩包永远不会被删除或修改**。
- **Deletion / 删除**：批量删除默认进入系统回收站；重命名、移动、归类都可一键撤销。
- **Context menu / 右键菜单**：只写 `HKCU\Software\Classes`，无需也不请求管理员权限，可随时在设置里移除。
- **Bundled engine / 内置引擎**：7-Zip 由构建脚本从官方站点（7-zip.org / github.com/ip7z/7zip）下载，构建日志记录 SHA-256。
