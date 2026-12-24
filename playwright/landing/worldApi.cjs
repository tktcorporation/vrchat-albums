const fs = require('node:fs');

/**
 * 撮影のときだけ読み込ませ、VRChat API への問い合わせに見本のワールドを返す。
 * 見本のワールドは架空なので、本物の API には問い合わせない。
 *
 * main に `--require` で渡すと、main が起動する処理本体にも NODE_OPTIONS で伝わる。
 * NODE_OPTIONS は空白で区切られるので、置き場所のパスは引用符で囲む。
 */
process.env.NODE_OPTIONS = `--require ${JSON.stringify(__filename)}`;

const worlds = JSON.parse(
  fs.readFileSync(process.env.LANDING_WORLDS_FILE, 'utf8'),
);
const API = 'https://api.vrchat.cloud/api/1/worlds/';
const realFetch = globalThis.fetch;

globalThis.fetch = async (input, init) => {
  const { url } = new Request(input, init);
  if (!url.startsWith(API)) {
    return realFetch(input, init);
  }
  const world = worlds[url.slice(API.length)];
  return world
    ? Response.json(world)
    : new Response(null, { status: 404, statusText: 'Not Found' });
};
