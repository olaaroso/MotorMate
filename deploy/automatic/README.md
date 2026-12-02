# MotorMate automatic releases

## 1. Record the working manual deployment on Ubuntu

At the root prompt use this single command in the regular shell:

    cp /root/motormate-rollback/20261202T061041Z/candidate-sha /root/motormate-rollback/20261202T061041Z/accepted-sha

## 2. Prepare GitHub on your Mac

From an existing MotorMate checkout, download the patch to Downloads and run:

    git fetch origin refs/heads/main
    git worktree add -b review/automatic-releases ../MotorMate-automation FETCH_HEAD
    cd ../MotorMate-automation
    git apply --check --index "$HOME/Downloads/MotorMate-automation.patch"
    git apply --index "$HOME/Downloads/MotorMate-automation.patch"
    git diff --cached --check
    git commit -m "Test and publish MotorMate releases for opt-in VM updates"
    git push -u origin review/automatic-releases

On GitHub set Settings → Secrets and variables → Actions → Variables → New repository variable. Name it MOTORMATE_WEB_BUILD_ENV. Its value is the ten NEXT_PUBLIC_ lines from the working VM release's deploy/compose.env (one KEY=value per line). To select just those lines on the VM:

    grep '^NEXT_PUBLIC_' /root/motormate-releases/476a59dad4de628eaa33ff1d84faa38de9885679/deploy/compose.env

These are browser-visible values. The backend env, service-account credential, and tunnel token stay on Ubuntu. Open a PR into main. Require the MotorMate release test and images jobs, and enable reviewed PRs on main using branch protection. PR builds use example browser settings. A push to main builds with the real public settings and publishes two images plus a digest manifest after tests pass. GitHub Actions must be permitted to publish packages to this repository's GHCR namespace. Wait for the **push** workflow on the merged commit to succeed before VM setup.

## 3. Install on the existing Ubuntu VM, as root

The service needs docker compose, curl, git, gh, jq, flock and python3. Check the specific tools in the root shell:

    command -v docker curl git gh jq flock python3
    docker compose version

On Ubuntu with the appropriate apt repositories configured, install missing gh or jq with apt. Authenticate the root account's gh CLI with a read-only credential that can read repository contents, Actions runs and artifacts. For private GHCR packages configure Docker login for root with a registry credential with read:packages and access to the images. Do not use a deploy credential with repository write access. systemd will use root's stored CLI credentials; a temporary token exported in an SSH session is insufficient.

    gh auth login --hostname github.com
    gh api repos/olaaroso/MotorMate/actions/workflows/release.yml --jq .name
    docker login ghcr.io

Use this block **once**, after the automation PR merges. It verifies the manual baseline and the running image IDs, then installs the updater with the timer still disabled.

```bash
(
  set -euo pipefail
  umask 077
  state=/root/motormate-rollback/20261202T061041Z
  data=/var/lib/motormate-update
  old=$(cat "$state/accepted-sha")
  test "$old" = 476a59dad4de628eaa33ff1d84faa38de9885679
  base="/root/motormate-releases/$old"
  project=$(cat "$state/project")
  test ! -e "$data/accepted"
  for svc in backend frontend; do
    cid=$(docker ps -q --filter "label=com.docker.compose.project=$project" --filter "label=com.docker.compose.service=$svc")
    test "$(docker inspect -f '{{.Image}}' "$cid")" = "$(docker image inspect -f '{{.Id}}' "motormate-release/$project-$svc:$old")"
  done
  git -C "$base" fetch origin refs/heads/main
  read -rp "Reviewed automation PR merge SHA (40 hex characters): " install_sha
  [[ "$install_sha" =~ ^[a-f0-9]{40}$ ]]
  git -C "$base" merge-base --is-ancestor "$install_sha" FETCH_HEAD
  src=$(mktemp -d)
  trap 'rm -rf "$src"' EXIT
  git -C "$base" archive "$install_sha" deploy/automatic | tar -xf - -C "$src"
  install -m 755 "$src/deploy/automatic/update" /usr/local/sbin/motormate-update
  install -m 644 "$src"/deploy/automatic/motormate-update.{service,timer} /etc/systemd/system/
  install -d -m 700 "$data"
  install -m 600 "$state/project" "$data/project"
  install -m 600 "$state/new.images.yml" "$data/$old.yml"
  install -m 600 "$state/accepted-sha" "$data/accepted"
  systemctl daemon-reload
)
```

## 4. First supervised run and timer

During a cutover window run the service once. This can replace the two running containers and briefly interrupt service.

    systemctl start motormate-update.service
    journalctl -u motormate-update.service -n 40 --no-pager
    cat /var/lib/motormate-update/accepted

Confirm the accepted SHA equals the successful push run and check your signed-in Garage and a known mechanic. Then enable scheduling:

    systemctl enable --now motormate-update.timer
    systemctl list-timers motormate-update.timer

The VM checks the current main tip, requires a successful push run for that SHA, and pulls exactly the two digests in its artifact. Production remains on the prior SHA while tests run. A lock serializes updates. Failure during cutover restores the last accepted image pair and records the failed SHA. An interrupted switch is recovered on the next run. A future commit can be deployed normally. Inspect journalctl for errors; this version has local logging only. To retry a reviewed failed SHA, remove /var/lib/motormate-update/failed and start the service again.

To pause updates: systemctl disable --now motormate-update.timer. Let an already running cutover finish. Keep the accepted images, tagged manual release, state files, original release directory, its env files and credential. The updater deliberately retains the known-good Compose configuration; changes to its contract require manual review. Review and install future updater/unit changes separately. Image rollback cannot undo application database writes. Monitor VM disk usage and retain at least the accepted and previous release images.
