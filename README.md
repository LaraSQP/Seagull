# Seagull

A category-first, hierarchical code outline vsCode extension that lives in the Activity Bar, with integrated search/filtering and other small but useful features, designed to make the navigation source code faster and more straightforward.

### Motivation

**Seagull** began as a proof of concept, as an exploration of how vsCode's built-in Outline could be brought out of the Explorer and given a dedicated presence in the Activity Bar, thus, making a frequently used tool more accessible.

The project has evolved naturally beyond a simple relocation, rethinking the Outline as a standalone tool that retains its essential functionality, introduces selected improvements, and deliberately leaves out features that complicate rather than add value to the tool.

![Seagull at work](media/seagull-screenshot.jpg)

## Features

### Outline
- Hierarchical display of document symbols.
- Automatic removal of redundant root symbols.
- Configurable category order, with symbols always sorted alphabetically within each category.
- Automatic outline refresh when the active document changes or its contents are edited.
- Expand and collapse all nodes.
- Preserve expanded and collapsed states when the outline refreshes.
- Reveal the active editor symbol.
- Native vsCode symbol icons and theme colors.

### Navigation
- Navigate to a symbol's declaration by selecting it.
- Automatically reveal the active symbol in the outline.
- Show symbol references.
- Show call hierarchy.

### Keyboard navigation
- **Filter:**
  - `Enter` — move focus to the first visible symbol.
  - `Up` / `Down` — move focus to the first visible symbol.
  - `Shift + Up` / `Shift + Down` — browse filter history.
  - `Escape` — clear the filter.
- **Outline:**
  - `Up` / `Down` — move focus between visible symbols.
  - `Enter` — activate the focused symbol.
  - `Escape` or `Shift + Tab` — return focus to the filter.
  - Typing — return focus to the filter and insert the typed character.
  - `Backspace` or `Delete` — return focus to the filter and remove text as appropriate.

Keyboard focus moves between symbols independently of editor navigation.

### Search and filtering
- Live filtering of symbols by name (default).
- Preserve parent symbols when matching descendants.
- Automatically expand branches containing matches.
- Search types:
  - Regular (default): Lists prefix matches followed by substring matches.
  - Fuzzy : Matches characters in sequence, even when they aren't adjacent, eg, gpr can match getProductReady.
  - Regex: Full JavaScript syntax support.
- Include or exclude additional symbol details, such as function parameters.
- Navigate between search matches.
- Persistent search-mode and display preferences.

### Filter history
- Automatically record previous searches.
- Enable or disable history recording.
- Clear all entries or delete individual ones.
- Configure the maximum number of entries (10–999).
- Browse filter history using `Shift` + `Up` / `Down`.

![Seagull filter history](media/seagull-filter.png)

Filter history is stored in VS Code's workspace state, managed by VS Code. It is not written to the project directory.

Only the filter queries themselves are recorded. Seagull does not record the source code or symbols displayed in the outline as part of this history.

Disabling history stops new queries from being recorded but preserves existing entries. To remove them, use **Clear all** in the filter history popup.

### Selection and actions
- Context menu actions for selected symbols:
  - Copy symbol name(s).
  - Copy qualified symbol name(s).
  - Find References and Show Call Hierarchy (single-selection only).

## Configuration

**Seagull** exposes the following workspace setting:

| Setting                | Description                                                |
| ---------------------- | ---------------------------------------------------------- |
| `seagull.categoryOrder` | Controls the priority of symbol categories in the outline. |

The default category order is:

1. `functions`
2. `events`
3. `classes`
4. `interfaces`
5. `types`
6. `namespaces`
7. `variables`
8. `constants`
9. `data`
10. `other`

Categories can be reordered by editing `seagull.categoryOrder` in `.vscode/settings.json`. Symbols within each category always remain alphabetically sorted.

Other preferences, including search modes, display options, and filter history, are persisted automatically in workspace state.

## Language Support

**Seagull** is language-agnostic and relies on VS Code's Document Symbol Provider API to retrieve symbols.

It can work with any language for which an installed language extension or language server provides document symbols. No language-specific implementation is required in **Seagull**.

**Tested:** C, C++, C#, Python, Java, Kotlin, TypeScript, JavaScript, GDScript, HTML, CSS, JSON, and XML.

**Potentially supported:** Any other language with a compatible Document Symbol Provider.

## Installation

Requires Visual Studio Code 1.146.0 or later.

Install the packaged `.vsix` file using:

1. Open the Extensions view.
2. Open the Extensions view's `...` menu.
3. Select **Install from VSIX...**.
4. Choose the **Seagull** package.

## Building

**Seagull** uses the standard VS Code extension development toolchain.

No additional tools or global dependencies are required.

## License

**Seagull** is released under the [MIT License](LICENSE).