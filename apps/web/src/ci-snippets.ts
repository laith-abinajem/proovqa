// The CI snippets the dashboard offers (Integrations): GitHub Actions and GitLab CI. Both run the
// same command, and keep one Proov comment on the pull / merge request, found by the hidden mark
// prSummary writes (@proov/client) — never another tool's comment.

/** The comment mark prSummary puts in every summary (packages/client). */
export const SUMMARY_MARK = '<!-- proov-pr-summary -->';

export const GITHUB_WORKFLOW = `# .github/workflows/proov.yml — test every preview deployment; fail on the bugs the change
# introduced (compared with production) and keep one Proov comment on the pull request.
name: Proov QA
on: [deployment_status]
permissions: { contents: read, pull-requests: write }
jobs:
  proov:
    if: github.event.deployment_status.state == 'success'
    runs-on: ubuntu-latest
    steps:
      # Event values reach the scripts as environment variables, never pasted into them.
      - env:
          PREVIEW_URL: \${{ github.event.deployment_status.target_url }}
          PRODUCTION_URL: \${{ vars.PRODUCTION_URL }}
          PROOV_API_URL: \${{ secrets.PROOV_API_URL }}
          PROOV_API_KEY: \${{ secrets.PROOV_API_KEY }}
        run: npx proov ci "$PREVIEW_URL" --baseline "$PRODUCTION_URL" --new-only --fail-on S2 --junit proov.xml --summary proov.md
      # One Proov comment per pull request, found by its hidden mark — never another tool's comment.
      # A deployment without an open pull request (production) has nothing to comment on.
      - if: always()
        env:
          GH_TOKEN: \${{ github.token }}
          SHA: \${{ github.event.deployment.sha }}
        run: |
          [ -f proov.md ] || exit 0
          pr=$(gh pr list --repo "$GITHUB_REPOSITORY" --state open --search "$SHA" --json number -q '.[0].number')
          if [ -z "$pr" ]; then echo "No open pull request for $SHA, so no comment."; exit 0; fi
          id=$(gh api "repos/$GITHUB_REPOSITORY/issues/$pr/comments" --paginate -q '.[] | select(.body | contains("<!-- proov-pr-summary -->")) | .id' | tail -n 1)
          if [ -n "$id" ]; then gh api -X PATCH "repos/$GITHUB_REPOSITORY/issues/comments/$id" -F body=@proov.md > /dev/null
          else gh pr comment "$pr" --repo "$GITHUB_REPOSITORY" --body-file proov.md; fi
      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: proov-report
          path: |
            proov.xml
            proov.md`;

/** Reads a merge request's notes (JSON) on stdin and prints the id of the last Proov note, or nothing. */
export const FIND_NOTE_JS = `let s='';process.stdin.on('data',(d)=>(s+=d)).on('end',()=>{const n=JSON.parse(s).filter((x)=>String(x.body).includes('${SUMMARY_MARK}')).pop();process.stdout.write(n?String(n.id):'')})`;

export const GITLAB_JOB = `# .gitlab-ci.yml — add this job. It tests each merge request's review app, fails on the bugs the
# change introduced (compared with production), shows them in the merge request's test report and
# keeps one Proov comment on it. CI/CD variables (masked): PROOV_API_URL, PROOV_API_KEY,
# PRODUCTION_URL, PROOV_GITLAB_TOKEN (project access token, api scope, Reporter).
proov:
  stage: test # after the job that deploys the review app
  image: node:22
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"
  variables:
    PREVIEW_URL: "https://$CI_COMMIT_REF_SLUG.review.example.com" # your review app's address
  script:
    - npx proov ci "$PREVIEW_URL" --baseline "$PRODUCTION_URL" --new-only --fail-on S2 --junit proov.xml --summary proov.md
  after_script:
    # One Proov comment per merge request, found by its hidden mark — never another tool's comment.
    - |
      [ -f proov.md ] || exit 0
      notes="$CI_API_V4_URL/projects/$CI_PROJECT_ID/merge_requests/$CI_MERGE_REQUEST_IID/notes"
      id=$(curl -sf --header "PRIVATE-TOKEN: $PROOV_GITLAB_TOKEN" "$notes?per_page=100&sort=asc" | node -e "${FIND_NOTE_JS}")
      if [ -n "$id" ]; then curl -sf -X PUT --header "PRIVATE-TOKEN: $PROOV_GITLAB_TOKEN" --data-urlencode "body@proov.md" "$notes/$id" > /dev/null
      else curl -sf -X POST --header "PRIVATE-TOKEN: $PROOV_GITLAB_TOKEN" --data-urlencode "body@proov.md" "$notes" > /dev/null; fi
  artifacts:
    when: always
    reports:
      junit: proov.xml
    paths: [proov.xml, proov.md]`;
