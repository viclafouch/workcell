<!-- intent-skills:start -->
## Skill Loading

Use the repository’s installed Intent. If it is unavailable, report the missing dependency instead of downloading a replacement.
Before editing files for a substantial task:
- Run `pnpm exec intent list` from the workspace root to see available local skills.
- If a listed skill matches the task, run `pnpm exec intent load <package>#<skill>` before changing files.
- Use the loaded `SKILL.md` guidance while making the change.
- Monorepos: when working across packages, run the skill check from the workspace root and prefer the local skill for the package being changed.
- Multiple matches: prefer the most specific local skill for the package or concern you are changing; load additional skills only when the task spans multiple packages or concerns.
<!-- intent-skills:end -->

# @workcell/console

Load `frontend-design`, `mobile-native` and `modern-web-guidance` before any change of the page, with the task as their arguments: with none, a skill answers with a greeting.

- **The page reads only.** Steering stays in the chat and over MCP, where the code checks the starter.
- **It never touches the database, and never polls**: the host hands it what it shows. The MCP App is the exception: no stream reaches its frame, so it reads again on a timer.
- **A list never reads a sandbox per worker.**
- **`src/theme.css` is a contract**: a distribution brands the page through its tokens. A value a component misses joins the theme first, under the name shadcn uses when one exists.
- **Pierre renders the Markdown, the code and the diffs**, the one exception to TanStack first: it colours a block while it streams, and shares one engine between the chat and the diffs.
- **The host loads the build**: after a change of the server side, build the console before you run the host tests.
- **The picture on top of the root `README.md`** shows the board on the demo data. Take it again, in both colour schemes, when the board changes its look.
