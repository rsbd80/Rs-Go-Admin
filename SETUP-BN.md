# RsLive Go Secure Admin — বাংলা সেটআপ

এই প্যাকেজে আছে:
- `admin.html` — মোবাইল-ফ্রেন্ডলি Admin Panel
- `worker.js` — GitHub API proxy; GitHub Token শুধু Worker Secret-এ থাকবে
- `wrangler.toml` — Worker deploy configuration

## 1) GitHub-এ Admin Panel যোগ করুন
1. আপনার `RsLive-Go` repository খুলুন।
2. পুরোনো `admin.html`-এর backup রাখুন (যেমন `admin-old.html`)।
3. এই প্যাকেজের নতুন `admin.html` দিয়ে repository-র `admin.html` replace করুন।
4. Commit করুন।

## 2) Cloudflare Worker তৈরি
1. Cloudflare Dashboard → Workers & Pages → Create → Worker.
2. Worker-টির নাম দিন `rslivego-admin-api`.
3. `worker.js`-এর সম্পূর্ণ কোড Worker editor-এ paste করে Deploy করুন।
4. Worker → Settings → Variables and Secrets-এ নিচেরগুলো যোগ করুন।

### Variables (Text)
- `GITHUB_OWNER` = `rsbd80`
- `GITHUB_REPO` = `RsLive-Go`
- `GITHUB_BRANCH` = `main`
- `ALLOWED_ORIGIN` = `https://rslivego.pages.dev`

আপনার Pages domain আলাদা হলে `ALLOWED_ORIGIN`-এ সেই exact origin দিন। একাধিক origin হলে comma দিয়ে আলাদা করুন।

### Secrets (Secret)
- `GITHUB_TOKEN` = GitHub Fine-grained Personal Access Token
  - Repository access: শুধু `RsLive-Go`
  - Permissions: Contents = Read and write
  - Metadata = Read-only
- `ADMIN_PASSWORD` = আপনার নিজের শক্তিশালী Admin Password
- `SESSION_SECRET` = কমপক্ষে 32 অক্ষরের random secret

**গুরুত্বপূর্ণ:** GitHub Token কখনো `admin.html`, browser storage বা chat-এ লিখবেন না। পুরোনো admin পেজে token আগে ব্যবহার করে থাকলে সেটি GitHub থেকে revoke করে নতুন token তৈরি করুন।

## 3) Admin Panel-এ Worker URL বসান
নতুন `admin.html`-এ এই লাইন খুঁজুন:
`const API = "https://YOUR-WORKER-SUBDOMAIN.workers.dev";`
এখানে আপনার Worker-এর আসল URL বসান। উদাহরণ: `https://rslivego-admin-api.<your-subdomain>.workers.dev`
Commit করুন। Pages deploy শেষ হলে খুলুন:
`https://rslivego.pages.dev/admin.html`

## 4) কীভাবে কাজ করবে
- Admin login password Worker যাচাই করবে।
- Worker 8 ঘণ্টার signed session token দেবে।
- GitHub Token Worker-এর বাইরে যাবে না।
- Match `data/matches/index.json`-এ ফাইলের নাম যোগ করে `data/matches/match-<timestamp>.json`-এ আলাদা JSON হিসেবে save হবে।
- Edit/Delete existing index-listed JSON file-এ হবে।
- Website settings `data/config.json`-এ save হবে।
- Notifications `data/notifications.json`-এ save হবে।

## 5) গুরুত্বপূর্ণ বর্তমান সাইট সংক্রান্ত নোট
আপনার বর্তমান `app.js`-এর CFG সেটিংস প্রথমে `localStorage` (`rslive_config`) থেকে নেয়; `data/config.json` থেকে নয়। তাই Admin Panel থেকে config publish করলেও বর্তমান `app.js`-এ ছোট integration change না করলে Site Name/Notice/Playlist ইত্যাদি সব public visitor-এর কাছে live হবে না। এই প্যাকেজের `app.js-integration.txt`-এ সেই integration-এর নির্দেশনা/কোড রয়েছে। আগে backup রেখে পরিবর্তন করুন।

আপনার repo README-তে `data/channels/index.json` বলা হলেও API listing-এ `data/channels` folder এখনো পাওয়া যায়নি। এই Admin build existing playlists in `data/config.json` ব্যবহার করে; Channels JSON management এই সংস্করণে আলাদা করে চালু করা হয়নি।

## 6) Deploy যাচাই
1. `https://<worker-url>/` সরাসরি খুললে `Not found` আসা স্বাভাবিক।
2. `admin.html`-এ password দিয়ে login করুন।
3. Website Settings-এ একটি ছোট পরিবর্তন করে Save & Publish দিন।
4. GitHub-এ `data/config.json` commit হয়েছে কিনা দেখুন।
5. একটি test match যোগ করে `data/matches/index.json` এবং নতুন match JSON তৈরি হয়েছে কিনা দেখুন।

কোনো সমস্যা হলে Worker-এর Logs-এ error দেখুন। GitHub API 404 হলে owner/repo/branch/path এবং Token permission যাচাই করুন।
