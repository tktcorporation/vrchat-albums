-- 同じログを読み直すたびに重複して入った行を消してから、一意インデックスを作る。
-- playerId は読めなかった時期があるので、入っている行を優先して残す
DELETE FROM `VRChatPlayerLeaveLogModels` WHERE `rowid` IN (
	SELECT `rowid` FROM (
		SELECT `rowid`, row_number() OVER (
			PARTITION BY `playerName`, `leaveDateTime` ORDER BY `playerId` IS NULL, `rowid`
		) AS `position` FROM `VRChatPlayerLeaveLogModels`
	) WHERE `position` > 1
);--> statement-breakpoint
CREATE UNIQUE INDEX `playerName-leaveDateTime` ON `VRChatPlayerLeaveLogModels` (`playerName`,`leaveDateTime`);