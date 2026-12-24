# 開発を引き継ぐAI・開発者へ

フレームワークもビルドも使わない静的PWA。GitHub Pagesが `main` をそのまま公開する。

## 必ず守ること

- 有料APIや外部サービスの追加は、持ち主の許可を得てから行う。
- 公開リポジトリなので、訪問記録、「行きたい」リスト、バックアップJSON、`data/personal/`、メールアドレスを入れない。コミットにはGitHubのnoreplyアドレスを使う。
- 史実・伝承・推測を区別する。確認できないことは「不詳」「未確認」とし、補わない。
- 公開済みの場所の `id` と、IndexedDB `fubu-sanpocho` の構造は変えない。端末内の記録と結びついている。構造を変えるときは移行処理を付ける。

## 構成

- `js/app.js` 画面、`js/store.js` 端末内の保存とバックアップ、`js/util.js` 検索・並べ替え・距離、`js/map.js` 地図、`js/fubuos.js` FUBU-OSへの追記文
- `data/config.json` カテゴリー・国・起点、`data/spots/*.json` 場所
- `sw.js` オフライン対応。通信を優先し、圏外なら控えを出す

## 場所の追加

`data/spots/` のJSONに足す。新しいファイルを作ったら、`config.json` の `spotFiles` と `sw.js` の `FILES` にも加える。

- `era`: `{year, label, certainty}`。`certainty` は fact / legend / estimate / inference / unknown
- `history`: `{type, text}` の配列。`type` は fact / legend / inference / unknown
- `station`: `{name, minutes, lat, lng}`。14市の駅のうち最も近い駅と、徒歩の目安(直線距離×1.3÷分速80m)。徒歩50分以内だけに付ける。正確な時間を確認したら `exact: true`
- `access`: 任意。`station` を付けられない場所の行き方
- `summary`: 一覧と詳細の冒頭に出す説明
- `textFrom: "wikipedia"`: 解説が記事からの抜粋であることを示す。ライセンス表示が付く
- `locationApprox`: 座標が正確でなければ `true`
- `visit`: `hours`、`closed`(休み)、`fee`、`feeType`(free / paid)。時間・料金を書くときは、確認日 `checkedAt` と出典 `source` も書く
- `photo`: Wikimedia Commonsの画像だけを使い、作者とライセンスを必ず書く

## 変更後

`node tools/check.mjs` を通し、iPhoneの画面幅で表示を確かめてから `main` に入れる。
