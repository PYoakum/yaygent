![](./src/assets/hero.png)

# 🎉 yaygent 🎉

A general-purpose, goal-driven agentic workflow tool, written in JavaScript for the Bun Runtime.


## Components

![](./src/assets/architecture.png)

| Component | Description |
|-----------|-------------|
| **goals-maker** | TUI for generating goals.json files using LLM providers |
| **goals-cli** | Command-line tool for executing goal-driven workflows |
| **goal-keeper** | Session server with REST API and MCP interfaces |
| **output-eval** | Post-completion analysis and scoring service |

## Requirements

- [Bun](https://bun.sh/) v1.0.0+
- An LLM API key (Anthropic, OpenAI, ngrok.ai, Cloudflare AI, or compatible endpoint)
- ffmpeg (optional, for audio processing, installs with `bun run install-all`)
- Coqui TTS (optional, for text-to-speech, installs with `bun run install-all`)

## Installation

```bash
# Install Bun if not already installed
curl -fsSL https://bun.sh/install | bash

# Clone the repository
git clone https://github.com/your-repo/yaygent.git
cd yaygent

# Install all packages (includes ffmpeg check and TTS models)
bun run install-all

# Or skip optional dependencies
bun run install-all --skip-ffmpeg --skip-tts
```

### Individual Install Scripts

```bash
bun run install-ffmpeg   # Install ffmpeg only
bun run download-tts     # Download TTS models only
```

## Quick Start

```bash
# Launch the interactive menu
bun run yaygent

# Or use direct commands:
bun run yaygent maker    # Launch Goals Maker TUI
bun run yaygent cli      # Launch Goals CLI TUI
bun run yaygent server   # Start Goal Keeper server
bun run yaygent run      # Run workflow with goals file
```

---

## Goals Maker

Terminal-based application for generating `goals.json` files using LLM providers. Pure JavaScript, zero dependencies.

### Usage

```bash
bun run yaygent maker
# Or directly:
cd src/goals-maker && bun run start
```

### Flow

1. **Select LLM Provider**: Arrow keys to navigate, Enter to select
2. **Configure Connection**: Enter API endpoint, model name, and API key
3. **Describe Goals**: Multiline input, type `.done` on new line to submit
4. **Generate**: LLM generates valid `goals.json`
5. **Save**: Review and save to file
6. **Post-Generation Menu**: Choose execution mode

### Post-Generation Options

| Option | Description |
|--------|-------------|
| **Run Agent** | Execute the pipeline with default settings |
| **Run Agent (Debug)** | Execute with verbose debug output |
| **Putter (Throttled)** | Slow execution with 5s delays to avoid rate limits |
| **Vigilant Mode** | Auto-retry workflow with error learning (up to 3 attempts) |
| **Add New Goals** | Generate additional goals to append |
| **Run Agent (Advanced)** | Launch full TUI for granular configuration |

### Supported Providers

| Provider | Default Endpoint | Default Model |
|----------|-----------------|---------------|
| Anthropic | `https://api.anthropic.com/v1/messages` | `claude-sonnet-4-20250514` |
| OpenAI | `https://api.openai.com/v1/chat/completions` | `gpt-4o` |
| ngrok.ai | User-defined | User-defined |
| Cloudflare AI | User-defined | User-defined |
| Custom | User-defined | User-defined |

---

## Goals CLI

Command-line tool for goal-driven AI workflows with context management.

### Usage

```bash
bun run yaygent cli
# Or directly:
cd src/goals-cli && bun goals-cli.js --goals <path> --context <path> [options]
```

### Arguments

| Argument | Alias | Description |
|----------|-------|-------------|
| `--goals` | `-g` | Path to the goals JSON file (required) |
| `--context` | `-c` | Path to the context directory (required) |
| `--config` | `-C` | Path to configuration file |
| `--output` | `-o` | Output destination (file path or 'stdout') |
| `--format` | `-f` | Output format: json, markdown, text |
| `--verbose` | `-v` | Enable verbose logging |
| `--dry-run` | `-d` | Validate inputs without executing |

### Environment Variables

| Variable | Description |
|----------|-------------|
| `GOALS_API_KEY` | API key for the LLM endpoint |
| `GOALS_API_URL` | Override endpoint URL from config |
| `GOALS_MODEL` | Override model name from config |

### TUI Mode

```bash
bun run yaygent cli
```

| Tab | Key | Description |
|-----|-----|-------------|
| Goals | `1` | Edit goals (form view and JSON editor) |
| Context | `2` | Manage context files, AI-edit support |
| Execute | `3` | Run workflows, view session status |
| Output | `4` | View output bundles with score visualization |

---

## Goal Keeper (Session Server)

![](./src/assets/workstream.png)

*The Goal Keeper service manages the session and agentic workstream*

Session management server with REST API and MCP interfaces.

### Start Server

```bash
bun run yaygent server
# Or directly:
cd src/goal-keeper && bun start    # Production
cd src/goal-keeper && bun dev      # Development with file watching
```

Server runs on `http://localhost:3000`.

### Environment

```bash
export PORT=3000
export LLM_API_KEY=your-key
export LLM_MODEL=claude-sonnet-4-20250514
```

### Available Tools

| Category | Tools |
|----------|-------|
| **Notepad** | `notepad_create`, `notepad_write`, `notepad_read`, `notepad_list`, `notepad_delete` |
| **Code & Files** | `code_editor`, `file_create`, `read_file`, `javascript_execute`, `bash_command`, `python_runner`, `golang_exec`, `framework_exec`, `project_scaffold`, `token_replace` |
| **Database** | `sqlite_create`, `database_execute`, `sql_runner` |
| **Network** | `http_request`, `tcp_connect`, `browser_request`, `net_tools`, `context_research_browser` |
| **Documents** | `docx_md`, `md_docx`, `pdf_export`, `tablemaker` |
| **Email** | `compose_email`, `read_email` |
| **Audio/TTS** | `tts`, `stt`, `voice_clone`, `edit_audio`, `audio_cleanup`, `create_drum`, `midi_mp3` |
| **3D/Graphics** | `create_image`, `create_obj`, `create_mesh` |
| **AI/Research** | `make_goals`, `analyze_research`, `review_research`, `persona_compose` |

---

## Output Evaluation

Post-completion analysis service that evaluates session outputs and assigns quality scores.

### Usage

```bash
cd src/action-plan
export LLM_API_KEY=your-api-key
node output-eval.js --bundle ./output/bundle-xxx
```

### Options

| Option | Description |
|--------|-------------|
| `--bundle`, `-b` | Path to session bundle (required) |
| `--output`, `-o` | Output directory |
| `--format`, `-f` | Output format: markdown, json, all |
| `--verbose`, `-v` | Enable verbose logging |

### Scoring Rubric

| Dimension | Weight | Description |
|-----------|--------|-------------|
| Task Completion | 30% | Did tasks achieve their stated objectives? |
| Output Quality | 25% | Are outputs well-formed and useful? |
| Tool Utilization | 20% | Were tools used effectively and correctly? |
| Goal Alignment | 15% | Do results satisfy original goal criteria? |
| Process Efficiency | 10% | Was execution efficient and well-organized? |

### Grade Mapping

| Score | Grade | Description |
|-------|-------|-------------|
| 90-100 | A | Excellent |
| 80-89 | B | Good |
| 70-79 | C | Satisfactory |
| 60-69 | D | Needs Improvement |
| 0-59 | F | Unsatisfactory |

---

## Goals File Format

```json
{
  "version": "1.0",
  "metadata": {
    "name": "Project Goals",
    "description": "Description of the goals",
    "author": "author-name",
    "tags": ["tag1", "tag2"]
  },
  "goals": [
    {
      "id": "goal-id",
      "objective": "Clear statement of what should be accomplished",
      "priority": 1,
      "criteria": {
        "success": ["Criterion 1"],
        "acceptance": ["Minimum requirement"],
        "validation": "automated"
      },
      "constraints": ["Constraint 1"],
      "dependencies": ["other-goal-id"],
      "context": { "key": "value" }
    }
  ],
  "globalContext": { "key": "value" }
}
```

## LLM Resources

Guide for LLMs to extend and customize yaygent

```

src/LLM_GOALS_INSTRUCTIONS.yml  # guide to scaffolding compatible goals.
src/MCP_TOOL_REQUIREMENTS.md    # guide to extend MCP functionality.
src/TOOL_CREATION_GUIDE.md      # guide to extend the tool registry.

```


---

## Project Structure

```
yaygent/
├── package.json
├── README.md
└── src/
    ├── yaygent.js           # Main launcher
    ├── goals-maker/         # Goal generation TUI
    ├── goals-cli/           # CLI and TUI for workflow execution
    ├── goal-keeper/         # Session server
    ├── action-plan/         # Output evaluation service
    ├── output-eval/         # Evaluation utilities
    └── scripts/
        ├── install-all.js   # Unified installer
        ├── install-ffmpeg.js # ffmpeg installer
        └── download-tts.js  # TTS model downloader
```

## License

MIT
