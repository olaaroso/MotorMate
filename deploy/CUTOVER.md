# MotorMate manual cutover

This release brings the deployment changes onto the reviewed main branch. The frontend is `https://motormate.site` and the API is `https://api.motormate.site`. Keep the separately managed Docker tunnel running. Execute each block on the machine named in its heading. Keep the same Bash session for the VM blocks, or restore the saved variables as described under rollback. The release manifest distributed with the patch contains its base SHA, tree and per-file checksums. Commands that publish code or switch containers below are for the operator after review.

## 1. Mac • apply in an independent checkout

Open a terminal in your existing MotorMate Git checkout. Download the patch and manifest. The ZIP is for inspecting full files. The patch carries binary data and Git modes.

```bash
git status --short --branch
git fetch origin main deployment/production-review
base=ff9eceeae8361bad2857579776b98a42e4883bcb
patch="$HOME/Downloads/MotorMate-main-ff9ecee.patch"
root=$(git rev-parse --show-toplevel)
review="$(dirname "$root")/MotorMate-main-integration"
git worktree add -b review/main-deployment-integration "$review" "$base"
cd "$review"
git apply --check --index "$patch" && git apply --index "$patch"
git diff --cached --check && git --no-pager diff --cached --stat
git write-tree
```

Compare the tree printed by `git write-tree` with the delivered manifest. Review the staged diff and record a local commit. Your original checkout keeps its edits.

```bash
git diff --cached -- Backend/app/api/routes_auth.py
git commit -m "Integrate MotorMate deployment with current main"
git fetch origin main
git rev-parse origin/main
```

If `origin/main` advanced, retain this review branch. Start another worktree from the new tip and cherry-pick the local integration commit there. Resolve each conflict against the newer feature behavior. Inspect even cleanly merged overlaps, especially account, vehicle, photo and prediction code. Re-run all build and smoke gates on that new result. If the cherry-pick needs reconsideration, `git cherry-pick --abort` returns that new worktree to its starting state.

```bash
# Only if main advanced; run from the review worktree.
reviewed=$(git rev-parse HEAD)
git worktree add -b review/main-deployment-refreshed "${review}-refreshed" origin/main
cd "${review}-refreshed"
git cherry-pick "$reviewed"
git diff origin/main...HEAD --check
git diff --stat origin/main...HEAD
```

## 2. Mac • test before requesting a merge

Use Docker Desktop or a disposable Linux builder with Docker Compose v2, Python 3 and registry access. Create local example files in the clean review worktree only. The commands use synthetic public web settings; never copy these files onto your existing server. A real login test requires a disposable Firebase project with email/password enabled and a test mailbox.

```bash
cp -n deploy/compose.env.example deploy/compose.env
cp -n deploy/backend.env.example deploy/backend.env
docker compose --env-file deploy/compose.env -f docker-compose.production.yml config --quiet
docker compose --env-file deploy/compose.env -f docker-compose.production.yml config --format json | python3 deploy/verify_config.py
docker compose -p motormate-review --env-file deploy/compose.env -f docker-compose.production.yml build --pull
```

The first three checks must exit zero. The Compose build must complete both images. Run the frontend toolchain directly as well. Enter Node 22 in the project shell, or run the following container from the review root; it builds in a disposable directory so Linux modules do not land on the Mac. The mounted env file contains only the **example** web build settings.

```bash
docker run --rm --env-file deploy/compose.env.example -e MOTORMATE_STANDALONE=1 \
  -v "$PWD/Frontend:/source:ro" -w /tmp/frontend node:22-bookworm-slim sh -ec '
    cp -R /source/. . && rm -rf node_modules .next
    npm ci
    npx --no-install tsc --noEmit
    npm run build
    npm run lint'
```

Expected results are a successful lockfile install, type check and standalone build. Record lint's exact exit status and compare any failures against pinned main with the same command. Fix introduced errors before proceeding. In an environment without font download access, Next may also report a Google Fonts error during the build.

Run all backend fixtures with the production packages and a temporary MongoDB. Execute from the review root in Bash. Use a unique network, a fresh container and a generated test database. These commands use no production credentials.

```bash
(
  set -eu
  tag=motormate-review-backend
  docker build -t "$tag" Backend
  docker build -t motormate-review-backend-tests - <<EOF
FROM $tag
USER root
RUN python -m pip install pytest pytest-asyncio pytest-mock && python -m pip check
EOF
  testnet=motormate-review-$$
  mongobox=motormate-review-mongo-$$
  docker network create "$testnet" >/dev/null
  trap 'docker rm -f "$mongobox" >/dev/null 2>&1 || true; docker network rm "$testnet" >/dev/null 2>&1 || true' EXIT
  docker run -d --rm --name "$mongobox" --network "$testnet" --network-alias testmongo mongo:8 >/dev/null
  for i in $(seq 1 40); do docker exec "$mongobox" mongosh --quiet --eval 'db.adminCommand({ping:1}).ok' >/dev/null 2>&1 && break; sleep 1; done
  docker run --rm --network "$testnet" -e MOTORMATE_TEST_MONGO_URL=mongodb://testmongo:27017 \
    -e PYTHONDONTWRITEBYTECODE=1 -v "$PWD/Backend/app/tests:/app/app/tests:ro" \
    motormate-review-backend-tests python -m pytest -p no:cacheprovider -q app/tests
)
```

Expect zero failures. The opt-in NHTSA smoke in `Test_Real.py` can be run in the same disposable network with `-e RUN_LIVE_INTEGRATION_TESTS=1` and `python -m pytest -q app/tests/Test_Real.py`. External NHTSA access is required. For the direct PyTorch export check, in the same review root:

```bash
docker run --rm -v "$PWD/Backend:/source:ro" -w /tmp python:3.13-slim-bookworm sh -ec '
  cp -R /source /tmp/modelcheck
  cd /tmp/modelcheck
  python -m pip install numpy==2.3.5
  python -m pip install --index-url https://download.pytorch.org/whl/cpu torch==2.14.0
  python scripts/export_cpu_model.py'
```

Expected result is the exporter's verified-vector count and successful numerical comparison. PyTorch and MLflow are development dependencies. Production starts with NumPy and the packaged weights.

## 3. Mac • reviewed PR and exact release

After the build and tests pass and you choose to publish:

```bash
branch=$(git branch --show-current)
head=$(git rev-parse HEAD)
git push -u origin "$branch"
pr=$(gh pr create --repo olaaroso/MotorMate --base main --head "$branch" \
  --title "Integrate production deployment on main" \
  --body "Reconciles the running deployment with main. Review the account, rental, garage, runtime and cutover changes, and the recorded build and test results.")
gh pr view "$pr" --web
gh pr checks "$pr" --watch
```

Have a teammate review the diff and the test evidence. The current Backend CI job installs packages and has its test step commented out. A green run alone does not establish these release checks. When the PR is approved and matches the tested head, merge through your normal repository rules:

```bash
gh pr merge "$pr" --merge --match-head-commit "$head"
gh pr view "$pr" --json state,mergeCommit --jq '[.state,.mergeCommit.oid] | @tsv'
git fetch origin main
merged=$(gh pr view "$pr" --json mergeCommit --jq '.mergeCommit.oid')
git merge-base --is-ancestor "$merged" origin/main
git diff --exit-code "$head^{tree}" "$merged^{tree}"
printf '%s\n' "$merged"
```

Wait for state `MERGED` if the repository uses a merge queue. If the trees differ, inspect the difference and repeat the build and acceptance checks on the actual merged commit before using it. Record its 40-character SHA for the VM. A later push to main does not change the chosen release.

## 4. Ubuntu VM • inventory and rollback checkpoint

First run this read-only command. It shows published ports and container names without printing environment variables or the tunnel command.

```bash
docker ps --format 'table {{.Names}}\t{{.Image}}\t{{.Ports}}'
```

In Bash, enter the running **MotorMate backend** container name when prompted. These blocks require the standard two-service production Compose file from this deployment. If its labels list additional override files, capture those and their effective settings before proceeding. Compare the running container IDs, current working directory and published ports. A Git HEAD records the checkout; immutable image IDs record the software actually running.

```bash
bash
set -euo pipefail
umask 077
read -r -p "Running MotorMate backend container name: " backend_name
project=$(docker inspect -f '{{ index .Config.Labels "com.docker.compose.project" }}' "$backend_name")
old=$(docker inspect -f '{{ index .Config.Labels "com.docker.compose.project.working_dir" }}' "$backend_name")
files=$(docker inspect -f '{{ index .Config.Labels "com.docker.compose.project.config_files" }}' "$backend_name")
test -n "$project" && test -d "$old"
test "$files" = "$old/docker-compose.production.yml"
oldc() { docker compose -p "$project" --project-directory "$old" --env-file "$old/deploy/compose.env" -f "$old/docker-compose.production.yml" "$@"; }
test "$(oldc ps -q backend)" = "$(docker inspect -f '{{.Id}}' "$backend_name")"
test -n "$(oldc ps -q frontend)"
oldc ps
git -C "$old" status --short --branch
git -C "$old" check-ignore -q deploy/compose.env
git -C "$old" check-ignore -q deploy/backend.env
stamp=$(date -u +%Y%m%dT%H%M%SZ)
state="$HOME/motormate-rollback/$stamp"
mkdir -p "$state/deploy"
chmod 700 "$state"
printf '%s\n' "$project" > "$state/project"
git -C "$old" rev-parse HEAD > "$state/prior-checkout-sha"
cp "$old/docker-compose.production.yml" "$state/"
ln -s "$old/Backend" "$state/Backend"
ln -s "$old/Frontend" "$state/Frontend"
cp "$old/deploy/compose.env" "$old/deploy/backend.env" "$state/deploy/"
chmod 600 "$state"/deploy/*.env
cred=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/run/secrets/firebase_service_account.json"}}{{.Source}}{{end}}{{end}}' "$backend_name")
test -f "$cred"
test "$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/run/secrets/firebase_service_account.json"}}{{.RW}}{{end}}{{end}}' "$backend_name")" = false
sudo cp --preserve=mode,ownership "$cred" "$state/firebase-admin.rollback.json"
printf 'services:\n' > "$state/rollback.images.yml"
for svc in backend frontend; do
  cid=$(oldc ps -q "$svc")
  image=$(docker inspect -f '{{.Image}}' "$cid")
  keep="motormate-rollback/$project-$svc:$stamp"
  docker image tag "$image" "$keep"
  printf '%s %s %s\n' "$svc" "$cid" "$image" >> "$state/running-images"
  printf '  %s:\n    image: "%s"\n' "$svc" "$keep" >> "$state/rollback.images.yml"
done
printf 'Rollback directory: %s\n' "$state"
curl -fsS http://127.0.0.1:8000/ready
```

Verify the prior config matches the running deployment before depending on it. Compare the live backend env with the rollback config **without displaying values**. Resolve any mismatch against your last known-good config. Confirm an Atlas backup/recovery point and Firebase project access before first production startup. An application image cannot reconstruct deleted identities, documents, cancellations or messages.

```bash
cat > "$state/check-env.py" <<'PY'
import json, subprocess, sys
expected = json.load(sys.stdin)["services"]["backend"]["environment"]
actual = json.loads(subprocess.check_output(["docker","inspect","--format","{{json .Config.Env}}",sys.argv[1]]))
actual = dict(item.split("=",1) for item in actual)
bad = [key for key,value in expected.items() if actual.get(key) != str(value)]
if bad:
    raise SystemExit("Backend config differs for keys: " + ", ".join(bad))
print("Running backend environment matches the saved Compose configuration.")
PY
oldc config --format json | python3 "$state/check-env.py" "$backend_name"
```

The old frontend image already contains its build configuration. The saved frontend image tag is essential for rollback. Leave the tunnel container and its token where they are.

## 5. Ubuntu VM • preflight and manual cutover

Use the merged SHA printed on the Mac. Prepare a separate release checkout and copy the ignored config from the running application. A local clean build at this stage leaves the current ports serving the prior containers.

```bash
read -r -p "Reviewed merged main SHA (40 hex characters): " merged
[[ "$merged" =~ ^[0-9a-f]{40}$ ]]
git -C "$old" fetch origin main
git -C "$old" merge-base --is-ancestor "$merged" origin/main
release="$HOME/motormate-releases/$merged"
mkdir -p "$(dirname "$release")"
git -C "$old" worktree add --detach "$release" "$merged"
test "$(git -C "$release" rev-parse HEAD)" = "$merged"
install -m 600 "$state/deploy/compose.env" "$release/deploy/compose.env"
install -m 600 "$state/deploy/backend.env" "$release/deploy/backend.env"
printf 'services:\n' > "$state/new.images.yml"
for svc in backend frontend; do
  printf '  %s:\n    image: "motormate-release/%s-%s:%s"\n' "$svc" "$project" "$svc" "$merged" >> "$state/new.images.yml"
done
newc() { docker compose -p "$project" --project-directory "$release" --env-file "$release/deploy/compose.env" -f "$release/docker-compose.production.yml" -f "$state/new.images.yml" "$@"; }
newc config --quiet
newc config --format json | python3 "$release/deploy/verify_config.py"
newc build --pull
```

The checker validates the two browser origins, API CORS, published ports and credential-mount configuration. If it reports an error, edit only the ignored **candidate** env file, then re-run the checker and build. Check that `DATABASE_NAME` is the database containing the team's existing cars and shops. Use the Atlas UI to confirm its collection counts. Verify `motormate.site` is an authorized Firebase Auth domain. Validate Firestore rules in the Firebase Rules simulator with two disposable UIDs: each can read/write its own `users/{uid}` profile and cannot read/write the other's. Confirm your credential has the Admin permissions used for token revocation checks, identity deletion and Firestore profile deletion. Never paste a key, reset URL or bearer token into an issue.

```bash
# Credential, project, Atlas, and model preflight. This does not start either background worker.
fb_project=$(newc config --format json | python3 -c 'import json,sys; print(json.load(sys.stdin)["services"]["frontend"]["build"]["args"]["NEXT_PUBLIC_FIREBASE_PROJECT_ID"])')
newc run --rm -T --no-deps -e "EXPECTED_FIREBASE_PROJECT=$fb_project" --entrypoint python backend - <<'PY'
import asyncio, os
from firebase_admin import firestore
from app.core.database import connect_to_mongo, mongo_ready, close_mongo_connection
from app.core.firebase_auth import _firebase_app
from app.services.ml_service import model_ready
assert os.access(os.environ["FIREBASE_SERVICE_ACCOUNT_PATH"], os.R_OK)
app = _firebase_app()
assert app.project_id == os.environ["EXPECTED_FIREBASE_PROJECT"]
firestore.client(app=app)
async def check():
    await connect_to_mongo()
    try:
        assert await mongo_ready() and model_ready()
    finally:
        await close_mongo_connection()
asyncio.run(check())
print("Credential initialization, MongoDB ping and CPU model passed.")
PY
# Confirm the actual two frontend build origins exist in the emitted client bundle.
newc run --rm -T --no-deps --entrypoint sh frontend -ec '
  for term in https://motormate.site https://api.motormate.site /api/mechanics/services /api/vin/vehicles/ /handoff-upload/; do
    grep -rlF "$term" /app/.next/static/chunks >/dev/null
  done'
```

Before using a real account, go through the acceptance flows below on a staging hostname or an isolated pair of ports, using a separate Atlas test database and Firebase test project. For an isolated VM rehearsal in a second clean checkout, set the **example** settings to a dedicated Firebase project and a dedicated Atlas database, set `NEXT_PUBLIC_APP_URL=http://localhost:3300`, `NEXT_PUBLIC_API_URL=http://localhost:8800`, `CORS_ORIGINS=http://localhost:3300`, and supply its separate read-only credential. Replace only the two host-side port bindings in a disposable Compose file, then start with a distinct project:

```bash
# In that isolated staging checkout after configuring its ignored deploy/*.env files.
sed -e 's/127.0.0.1:3000:3000/127.0.0.1:3300:3000/' -e 's/127.0.0.1:8000:8000/127.0.0.1:8800:8000/' docker-compose.production.yml > .compose-rehearsal.yml
docker compose -p motormate-rehearsal --env-file deploy/compose.env -f .compose-rehearsal.yml up --build -d --wait --wait-timeout 180
curl -fsS http://127.0.0.1:8800/ready
```

From the Mac, `ssh -N -L 3300:127.0.0.1:3300 -L 8800:127.0.0.1:8800 brian@VM_LAN_IP`. In another Mac terminal, `open http://localhost:3300/signin`. Use the separate staging hostnames with a phone-accessible HTTPS URL for the real QR camera test. A phone cannot reach your Mac's localhost. After the rehearsal, stop only that project with `docker compose -p motormate-rehearsal --env-file deploy/compose.env -f .compose-rehearsal.yml down` from the staging checkout.

During the cutover window define the rollback command first. Preserve the old images, checkout, configuration and separate tunnel throughout observation. The production app starts its rental reconciliation and account cleanup workers as soon as the backend starts.

```bash
rollback() {
  FIREBASE_SERVICE_ACCOUNT_FILE="$state/firebase-admin.rollback.json" docker compose \
    -p "$project" --project-directory "$state" --env-file "$state/deploy/compose.env" \
    -f "$state/docker-compose.production.yml" -f "$state/rollback.images.yml" \
    up -d --no-build --pull never --wait --wait-timeout 180 backend frontend
}
if ! newc up -d --no-build --pull never --wait --wait-timeout 180 backend frontend; then
  rollback
  echo "Restored prior images; investigate the candidate before another attempt."
else
  newc ps
  for svc in backend frontend; do
    test "$(docker inspect -f '{{.Image}}' "$(newc ps -q "$svc")")" = \
      "$(docker image inspect -f '{{.Id}}' "motormate-release/$project-$svc:$merged")"
  done
  printf '%s\n' "$merged" > "$state/candidate-sha"
fi
```

## 6. Acceptance, rollback and durable state

Run on the VM after a successful candidate start. Public and local readiness must say `ready: true`, `database: connected`, and report `maintenance-mlp-v1` loaded. Both homepages must end in HTTP 200; an initial redirect to `/landingPage` is expected. The public schema must be JSON from the API. The service response must contain a `services` array; compare it with a known existing shop and its services. Direct private access without a session returns 401.

```bash
for origin in http://127.0.0.1:8000 https://api.motormate.site; do
  curl -fsS "$origin/ready" | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["ready"] and d["database"]=="connected" and d["prediction_model"]=={"loaded":True,"version":"maintenance-mlp-v1"}; print("ready")'
  curl -fsS "$origin/api/mechanics/services" | python3 -c 'import json,sys; s=json.load(sys.stdin)["services"]; assert isinstance(s,list); print(len(s),"service names")'
done
for origin in http://127.0.0.1:3000 https://motormate.site; do
  curl -fsSL -o /dev/null -w '%{http_code} %{url_effective}\n' "$origin/"
done
curl -fsS https://api.motormate.site/openapi.json | python3 -c 'import json,sys; assert "/api/mechanics/services" in json.load(sys.stdin)["paths"]'
curl -sS -o /dev/null -w '%{http_code}\n' https://api.motormate.site/api/vin/vehicles/disposable
curl -sS -D - -o /dev/null -X OPTIONS https://api.motormate.site/api/vin/vehicles/disposable \
  -H 'Origin: https://motormate.site' -H 'Access-Control-Request-Method: GET' -H 'Access-Control-Request-Headers: authorization' | grep -Ei '^(HTTP/|access-control-allow-origin:)'
```

The preflight must return success with `access-control-allow-origin: https://motormate.site`. Keep the established tunnel routes for the frontend and API as separate whole hostnames. In a host-networked tunnel container, their origins are `http://127.0.0.1:3000` and `http://127.0.0.1:8000`. If your working connector uses another network arrangement, preserve its destinations. The `/api` path belongs in the app's route, outside the hostname build value.

**Signed-in acceptance.** On the Mac run `open https://motormate.site/signin`. Sign in to a disposable customer account. Open a second independently created tab in the same browser profile and sign in to a different test shop account. Refresh both tabs. Each should keep its own identity. Sign out in the second and confirm the first still shows its Garage. In browser Network, verify the Garage GET and the plural services GET actually go to `https://api.motormate.site` and return JSON. Confirm a pre-existing car and known public shop appear. Use the following checks on disposable data in staging before production, then run the read-only signed-in checks on production:

| Flow | Action and expected result |
|---|---|
| Accounts | Open `/signup` and register an account. Verify Firestore profile and consumer/business landing page. From `/signin` request a reset for the test mailbox and use its Firebase link. Old password fails, new one works. From Account delete only the disposable account with a fresh password. Expect HTTP 202, sign-out, then removal from Firebase Auth, Firestore and the appropriate Mongo records. The other account still signs in. A failed queued job stays in `account_deletions` and retries after its five-minute lease. |
| Garage | Add a harmless PDF to a disposable car and remove it after reload. In Maintenance save all three questionnaire values. In browser Network the PATCH must succeed before prediction POST. Add a recent battery replacement at the current mileage against a prediction containing Battery, then refresh. Battery moves to recently serviced. Removing the record restores the previous prediction. |
| Service | Customer finds a different user's shop, opens its links and books it. Shop accepts, customer sends a message, shop reads it and follows the notification. Shared history follows the customer's sharing selection. |
| ToolDrop | Use owner and borrower accounts with a disposable listing requiring two distinct photo angles. The owner approves today's rental and confirms handoff. Borrower issues a pickup QR. In a signed-out phone browser upload both images, then confirm pickup on desktop. Repeat at return and include a review. Both condition reports retain the correct two images. A used QR cannot accept another upload. A fresh unused QR expires after ten minutes. Rental notification links open the corresponding thread. |
| Storage privacy | The existing Cloudinary document flow preserves external asset URLs. Removing a document from Garage removes its Mongo reference. A previously issued Cloudinary URL can still serve the file. Verify provider delivery/deletion policy before storing confidential registrations or insurance documents. |

When every check passes, create the local acceptance record: `cp "$state/candidate-sha" "$state/accepted-sha"`. A public routing failure can coexist with healthy containers. If a release check fails, run `rollback`, repeat the local/public checks, and verify the prior container image IDs equal those saved in `running-images`. If you opened a new shell, recover the rollback command without relying on Git:

```bash
read -r -p "Absolute rollback directory from inventory: " state
project=$(cat "$state/project")
FIREBASE_SERVICE_ACCOUNT_FILE="$state/firebase-admin.rollback.json" docker compose \
  -p "$project" --project-directory "$state" --env-file "$state/deploy/compose.env" \
  -f "$state/docker-compose.production.yml" -f "$state/rollback.images.yml" \
  up -d --no-build --pull never --wait --wait-timeout 180 backend frontend
while read -r svc prior_container prior_image; do
  current=$(docker ps -q --filter "label=com.docker.compose.project=$project" --filter "label=com.docker.compose.service=$svc")
  test "$(docker inspect -f '{{.Image}}' "$current")" = "$prior_image"
done < "$state/running-images"
```

Image rollback restores application code and the saved configuration. MongoDB writes, new reviews and photos, triggered no-show cancellations, fees, notifications, removed assets or references, Firestore profile changes, password resets and Firebase identity deletion persist. An old backend may leave queued deletions pending. Record pending jobs and drain them on a corrected release. A database restore can discard other users' newer work; plan any data recovery separately. Old QR formats may require issuing a fresh code after cutover or rollback.

## 7. Future deployment automation

Implement this in a separate PR after one manual cutover and rollback rehearsal. The repository currently has a placeholder backend CI job and Qodana. First add real PR **and post-merge main** checks for backend fixtures, disposable Mongo, frontend type/build checks, public build configuration, image build, and readiness. Publish a pair of images to GHCR keyed by the full post-merge SHA and **their digests**, only after tests pass. Public Next build arguments must match production at build time. Store private Atlas/Firebase/tunnel material on the VM.

A small Ubuntu systemd timer can poll GitHub outbound with a read-only credential; the Proxmox host needs no inbound webhook, SSH from Actions, or privileged GitHub runner. Select the latest successful **push** run of the named release workflow on protected main; verify the exact SHA is reachable from main, its release manifest/digests match that run, and it is newer than the accepted SHA. Use a host lock (`flock`), skip already accepted releases, and check disk space. Pull both digests, record the prior image pair/config and use the same Compose project and manual readiness checks. Promote the local accepted SHA only after local and public acceptance. On failure restore the prior pair, record the failed SHA, alert the operator and avoid retrying that SHA until reviewed. Keep the previous images/config through the rollback window. No workflow, timer or hook is enabled by this package.
