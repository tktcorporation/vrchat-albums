-- 同じログを読み直すたびに重複して入った行を消してから、一意インデックスを作る。
-- 同じ退出で playerId のある行と無い行があれば、ある行を残す
DELETE FROM `VRChatPlayerLeaveLogModels` WHERE `rowid` IN (
	SELECT `rowid` FROM (
		SELECT `rowid`, row_number() OVER (
			PARTITION BY `playerName`, `leaveDateTime` ORDER BY `playerId` IS NULL, `rowid`
		) AS `position` FROM `VRChatPlayerLeaveLogModels`
	) WHERE `position` > 1
);--> statement-breakpoint
CREATE UNIQUE INDEX `leaveDateTime-playerName` ON `VRChatPlayerLeaveLogModels` (`leaveDateTime`,`playerName`);