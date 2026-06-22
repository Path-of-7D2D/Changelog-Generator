const fs = require("fs");
const https = require("https");
const path = require("path");
const { execFileSync } = require("child_process");

const versionTag = requiredEnv("INPUT_VERSION_TAG");
const githubToken = process.env.INPUT_GITHUB_TOKEN || "";
const explicitPreviousTag = process.env.INPUT_PREVIOUS_TAG || "";
const outputPath = process.env.INPUT_OUTPUT_PATH || "CHANGELOG.md";
const compareRef = process.env.INPUT_COMPARE_REF || "HEAD";
const includePrereleases = parseBoolean(process.env.INPUT_INCLUDE_PRERELEASES, false);
const includeCommitShas = parseBoolean(process.env.INPUT_INCLUDE_COMMIT_SHAS, true);

const groups = [
  ["feat", "Features"],
  ["fix", "Fixes"],
  ["perf", "Performance"],
  ["refactor", "Refactors"],
  ["docs", "Documentation"],
  ["test", "Tests"],
  ["build", "Build"],
  ["ci", "CI"],
  ["chore", "Chores"],
  ["style", "Style"],
  ["revert", "Reverts"],
  ["other", "Other Changes"],
];

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

async function main() {
  const previousTag = explicitPreviousTag || await discoverPreviousTag();
  const commits = getCommits(previousTag, compareRef);
  const changelog = renderChangelog(versionTag, previousTag, commits);

  const outputDirectory = path.dirname(outputPath);
  if (outputDirectory && outputDirectory !== ".") {
    fs.mkdirSync(outputDirectory, { recursive: true });
  }
  fs.writeFileSync(outputPath, changelog);

  setOutput("changelog_path", outputPath);
  setOutput("previous_tag", previousTag);
  setOutput("commit_count", String(commits.length));

  console.log(`Generated ${outputPath} with ${commits.length} commit(s).`);
  if (previousTag) {
    console.log(`Previous release tag: ${previousTag}`);
  } else {
    console.log("No previous release tag found; generated an initial changelog.");
  }
}

async function discoverPreviousTag() {
  if (githubToken && process.env.GITHUB_REPOSITORY) {
    try {
      const releases = await fetchReleases(githubToken, process.env.GITHUB_REPOSITORY);
      const previousRelease = releases.find((release) => {
        if (release.draft) {
          return false;
        }
        if (!includePrereleases && release.prerelease) {
          return false;
        }
        return release.tag_name !== versionTag;
      });

      if (previousRelease?.tag_name) {
        return previousRelease.tag_name;
      }
    } catch (error) {
      warn(`Could not discover releases through the GitHub API: ${error.message}`);
    }
  } else {
    warn("No github_token was provided; falling back to local tags.");
  }

  return discoverPreviousTagFromGit();
}

function discoverPreviousTagFromGit() {
  try {
    const rawTags = execFileSync("git", ["tag", "--sort=-creatordate"], { encoding: "utf8" });
    return rawTags
      .split(/\r?\n/)
      .map((tag) => tag.trim())
      .find((tag) => tag && tag !== versionTag) || "";
  } catch (error) {
    warn(`Could not discover local git tags: ${error.message}`);
    return "";
  }
}

function fetchReleases(token, repository) {
  const apiUrl = process.env.GITHUB_API_URL || "https://api.github.com";
  const requestUrl = new URL(`/repos/${repository}/releases?per_page=100`, apiUrl);

  return new Promise((resolve, reject) => {
    const request = https.get(requestUrl, {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "User-Agent": "Path-of-7D2D-Changelog-Generator",
        "X-GitHub-Api-Version": "2022-11-28",
      },
    }, (response) => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => {
        body += chunk;
      });
      response.on("end", () => {
        if (response.statusCode === 404) {
          resolve([]);
          return;
        }
        if (response.statusCode < 200 || response.statusCode >= 300) {
          reject(new Error(`GitHub API returned HTTP ${response.statusCode}: ${body}`));
          return;
        }
        try {
          resolve(JSON.parse(body));
        } catch (error) {
          reject(new Error(`Could not parse GitHub API response: ${error.message}`));
        }
      });
    });

    request.on("error", reject);
    request.end();
  });
}

function getCommits(previousTag, ref) {
  const range = previousTag ? `${previousTag}..${ref}` : ref;
  let rawLog = "";

  try {
    rawLog = execFileSync("git", [
      "log",
      range,
      "--pretty=format:%H%x1f%s%x1f%b%x1e",
    ], { encoding: "utf8" });
  } catch (error) {
    throw new Error(`Could not read git log for range '${range}'. Make sure checkout uses fetch-depth: 0. ${error.message}`);
  }

  return rawLog
    .split("\x1e")
    .filter(Boolean)
    .map((record) => {
      const [sha, subject, body = ""] = record.trim().split("\x1f");
      return { sha, subject, body };
    })
    .filter((commit) => commit.sha && commit.subject);
}

function renderChangelog(tag, previousTag, commits) {
  const changes = Object.fromEntries(groups.map(([key]) => [key, []]));
  const breaking = [];
  const conventionalPattern = /^(?<type>[a-z]+)(\([^)]+\))?(?<bang>!)?:\s*(?<description>.+)$/;

  for (const commit of commits) {
    const match = commit.subject.match(conventionalPattern);
    const type = match?.groups?.type ?? "other";
    const group = changes[type] ? type : "other";
    const description = match?.groups?.description ?? commit.subject;
    const entry = includeCommitShas
      ? `- ${description} (${commit.sha.slice(0, 7)})`
      : `- ${description}`;

    changes[group].push(entry);

    if (match?.groups?.bang || hasBreakingChangeFooter(commit.body)) {
      breaking.push(entry);
    }
  }

  const lines = [
    `# ${tag}`,
    "",
    previousTag
      ? `Changes since ${previousTag}.`
      : "Initial release changelog from all repository commits.",
    "",
  ];

  if (breaking.length > 0) {
    lines.push("## Breaking Changes", "", ...breaking, "");
  }

  for (const [key, title] of groups) {
    if (changes[key].length === 0) {
      continue;
    }
    lines.push(`## ${title}`, "", ...changes[key], "");
  }

  if (commits.length === 0) {
    lines.push("No commits found since the previous release.", "");
  }

  return lines.join("\n");
}

function hasBreakingChangeFooter(body) {
  return /(^|\n)BREAKING[ -]CHANGE:/i.test(body);
}

function requiredEnv(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is required.`);
  }
  return value;
}

function parseBoolean(value, fallback) {
  if (value == null || value === "") {
    return fallback;
  }
  return ["1", "true", "yes", "on"].includes(String(value).toLowerCase());
}

function setOutput(name, value) {
  if (!process.env.GITHUB_OUTPUT) {
    return;
  }
  fs.appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
}

function warn(message) {
  console.warn(`::warning::${message}`);
}
