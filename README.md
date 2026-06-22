# Changelog Generator

Shared GitHub Action for Path of 7D2D repositories.

It generates release notes from conventional commit subjects, grouped by commit
type, using commits from the previous GitHub Release to the current ref.

## Usage

The calling workflow should use `actions/checkout` with full history:

```yaml
- name: Checkout
  uses: actions/checkout@v7
  with:
    fetch-depth: 0

- name: Generate changelog
  uses: Path-of-7D2D/Changelog-Generator@main
  with:
    version_tag: ${{ inputs.version_tag }}
    github_token: ${{ secrets.GITHUB_TOKEN }}
    output_path: CHANGELOG.md
```

Then pass `CHANGELOG.md` to the release action:

```yaml
- name: Publish GitHub release
  uses: softprops/action-gh-release@v3
  with:
    tag_name: ${{ inputs.version_tag }}
    body_path: CHANGELOG.md
```

## Inputs

| Input | Required | Default | Description |
| --- | --- | --- | --- |
| `version_tag` | yes | | Current release tag, such as `0.1.0` or `v0.1.0`. |
| `github_token` | no | | Token used to discover previous GitHub Releases. |
| `previous_tag` | no | | Explicit changelog base tag. Skips release discovery. |
| `output_path` | no | `CHANGELOG.md` | File to write. |
| `compare_ref` | no | `HEAD` | Git ref compared against the previous tag. |
| `include_prereleases` | no | `false` | Include prereleases when finding the previous release. |
| `include_commit_shas` | no | `true` | Append short commit SHAs to entries. |

## Outputs

| Output | Description |
| --- | --- |
| `changelog_path` | Path to the generated changelog file. |
| `previous_tag` | Previous release tag used as the changelog base, if any. |
| `commit_count` | Number of commits included. |

## Conventional Commit Groups

Supported groups:

- `feat`
- `fix`
- `perf`
- `refactor`
- `docs`
- `test`
- `build`
- `ci`
- `chore`
- `style`
- `revert`

Commit subjects that do not match conventional commit syntax are grouped under
`Other Changes`.

Breaking changes are detected from `!` markers, such as `feat!: ...`, and from
`BREAKING CHANGE:` or `BREAKING-CHANGE:` footers.

## License

This project is licensed under the [MIT License](LICENSE).
