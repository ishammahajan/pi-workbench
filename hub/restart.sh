#!/bin/bash
# Restart the Pi hub from inside one of its own sessions, for example from the phone.
# The restart ends every session the hub runs, so it happens in a separate systemd unit,
# once all of them have been idle for a minute.
#   hub/restart.sh          Schedule the restart. Cancel: systemctl --user stop pi-hub-restart
#   hub/restart.sh check    Only show whether a session is busy.
# Result: journalctl --user -u pi-hub-restart

idle() {
	local id file last
	for id in $(tmux -L pi-hub list-sessions -F '#{session_name}' 2>/dev/null); do
		file=$(ls "$HOME"/.pi/agent/sessions/*/*"$id".jsonl 2>/dev/null | head -1)
		# A session without a file has no messages yet.
		[ -n "$file" ] || continue
		last=$(jq -r 'select(.type == "message") | "\(.message.role) \(.message.stopReason)"' "$file" 2>/dev/null | tail -1)
		case "$last" in
			"user "* | "toolResult "* | "assistant toolUse") echo "busy: $id"; return 1 ;;
		esac
	done
}

case "$1" in
	"")
		systemd-run --user --collect --quiet --unit=pi-hub-restart "$(realpath "$0")" wait || exit 1
		echo "Scheduled: the hub restarts once all of its sessions have been idle for a minute."
		;;
	check)
		idle && echo "idle"
		;;
	wait)
		end=$((SECONDS + 3600))
		while [ $SECONDS -lt $end ]; do
			# The second look leaves time to read the reply or send another message.
			if idle && sleep 60 && idle; then
				echo "restarting pi-hub"
				systemctl --user restart pi-hub && sleep 5 && systemctl --user is-active pi-hub
				exit
			fi
			sleep 10
		done
		echo "gave up after an hour: a session stayed busy"
		exit 1
		;;
	*)
		echo "Usage: hub/restart.sh [check]" >&2
		exit 2
		;;
esac
