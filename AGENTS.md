# AGENTS.md

## バイナリ登録の自動化（binreg, 2026-12-02）

画像・WebP・動画・音源・GLB・VRM・Blender/VRoid原本・ZIP等は、全AI共通の [binreg](https://github.com/celticmusic-nagoya/the-windbound-oath/blob/main/docs/agents/skills/binary-registration/SKILL.md) で登録する。`twoput.py probe --write-test` で実行環境を実測し、認証済みGit → Git Data API → 分割inbox（`binreg` Actionが組立・SHA-256照合）→ Release（95MiB超）の順に自動選択する。ユーザーへの手動アップロード依頼は、全経路が使えないことをprobe結果で示した場合の最終手段。公開リポジトリには承認済み素材（approval_ref・権利記載必須）のみ。未承認・非公開・編集原本は非公開リポジトリへ。作業ブランチ・レシート（`.binreg/receipts/`）・QA・PRを経由し、自動マージは承認済み・QA合格・登録ファイルのみのPRに限る。認証情報の露出、権限拡張、追加課金（Git LFS含む）は禁止。本リポジトリ固有の承認・公開ルールが優先する。
