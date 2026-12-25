import { getHost } from '../../lib/host';

/**
 * アプリのバージョン文字列を取得するユーティリティ。
 * 開発環境では package.json の値を優先する。
 */
export const getAppVersion = (): string => {
  // 本番では殻が持つアプリのバージョンを使う
  const appVersionDev = process.env.npm_package_version;
  if (appVersionDev !== undefined) {
    return appVersionDev;
  }

  const { appVersion } = getHost().info;

  if (!appVersion) {
    throw new Error('App version is undefined');
  }

  return appVersion;
};
