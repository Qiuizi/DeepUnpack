# Contributing to DeepUnpack · 参与贡献

感谢你愿意让 DeepUnpack 变得更好！Bug 反馈、功能建议、文档 / 翻译改进和代码 PR 都非常欢迎。
Thanks for helping make DeepUnpack better — bug reports, ideas, docs / translation fixes and code PRs are all welcome.

## 先聊聊 · Talk first

- **Bug**：请用 [Issue 模板](https://github.com/Qiuizi/DeepUnpack/issues/new/choose)，附上版本号（设置 → 关于）、Windows 版本、复现步骤，以及「显示详细日志」里的内容。**不要上传含隐私的压缩包或真实密码**，能用 `7z` 构造的最小样例最好。
- **想法 / 用法问题**：去 [Discussions](https://github.com/Qiuizi/DeepUnpack/discussions)。
- **安全问题**：请按 [SECURITY.md](SECURITY.md) 私下报告，不要公开 Issue。
- 较大的改动（新功能、改交互、加依赖）请先开 Issue / Discussion 对齐方向，避免白做。

## 本地开发 · Development setup

需要 Windows 10/11 x64、Node.js 20+、pnpm 10、Rust stable（MSVC 工具链）。

```powershell
pnpm install
./scripts/fetch-7zip.ps1      # 下载官方 7z.exe / 7z.dll 到 src-tauri/resources/7zip/（不入库）
pnpm tauri dev                # 开发模式
```

浏览器演示模式（不需要 Rust，适合改 UI / 截图）：`pnpm build && pnpm preview`，打开
`http://localhost:4173/?demo=unpack&theme=light&lang=zh`（`demo`: `unpack | browse | rename | tour`）。

## 提交前检查 · Before you open a PR

```powershell
pnpm build                    # tsc 类型检查 + Vite 打包，必须 0 错误
cd src-tauri
cargo test                    # 单元 + 端到端测试（真实 7z），必须全绿
cargo clippy --all-targets    # 建议无新增警告
```

- 新的后端行为请补测试：纯逻辑放模块内 `#[cfg(test)]`，涉及真实压缩包的放 `src-tauri/tests/e2e.rs`（用 7z 现场构造数据，不要提交二进制样例）。
- **双语**：界面文案写中文并在 `src/lib/i18n.tsx` 补英文；Rust 返回给界面的中文消息请在 `src/lib/backend-i18n.json` 加翻译规则，`cargo test --test i18n` 会检查没有漏翻。
- **安全底线**：绝不删除 / 修改用户的原始压缩包；任何解压都要经过路径穿越检查与磁盘空间预检；密码不写日志、不明文落盘。
- 不提交构建产物、`node_modules`、`src-tauri/resources/7zip/*.exe|dll`、任何密钥（如更新签名私钥）。

## 提交规范 · Commits & PRs

- 一个 PR 只做一件事，标题用祈使句，可加前缀：`feat:` `fix:` `docs:` `refactor:` `test:` `chore:`。
- 界面改动请附前后截图或 GIF（演示模式即可）。
- 用户可感知的变化请在 `CHANGELOG.md` 的 `Unreleased` 下补一行。

## 发版（维护者） · Releasing (maintainers)

1. 同步修改 `package.json`、`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json` 的版本号，更新 `CHANGELOG.md`。
2. `pnpm tauri build` → `./scripts/package-release.ps1` 生成安装包、便携版与 `SHA256SUMS.txt`。
3. 推送 `vX.Y.Z` tag，`release.yml` 会构建并发布；配置了仓库 Secret `TAURI_SIGNING_PRIVATE_KEY`（及可选 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`）时还会生成签名的 `latest.json` 供应用内更新使用。
4. 用新的 SHA-256 更新 `packaging/scoop` 与 `packaging/winget` 清单。

提交贡献即表示你同意以 [MIT License](LICENSE) 授权你的代码。
By contributing you agree that your contributions are licensed under the [MIT License](LICENSE).
