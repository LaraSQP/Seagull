# Seagull

A category-first, hierarchical code outline for VS Code that lives in the Activity Bar, with integrated search and filtering, keyboard navigation, and other useful features designed to make source code navigation faster and more straightforward.

A category-first, symbol-based code outline for VS Code, presented in a dedicated Activity Bar view. Seagull organizes document symbols into configurable categories and provides integrated search, filtering, and keyboard navigation to make source code easier to explore.

### Motivation

**Seagull** began as a proof of concept, exploring how VS Code's built-in Outline could be brought out of the Explorer and given a dedicated presence in the Activity Bar, making a frequently used tool more accessible.

The project has evolved naturally beyond a simple relocation, rethinking the Outline as a standalone tool that retains its essential functionality, introduces selected improvements, and deliberately leaves out features that complicate rather than add value to the tool.

![Seagull at work](media/seagull-screenshot.webp)

## Features

### Outline

- Hierarchical display of document symbols.
- Automatic removal of redundant root symbols.
- Configurable category order.
- Alphabetical sorting within categories, except inside callable scopes, where source order is preserved.
- Automatic outline refresh when the active file changes or its contents are edited.
- Expand and collapse all nodes.
- Preserve expanded and collapsed states when the outline refreshes.
- Highlight and reveal the symbol corresponding to the editor cursor position.
- Display the total number of symbols and the number currently shown after filtering.
- Native VS Code symbol icons and theme colors.
- Protection against excessively large or deeply nested outlines (10,000 symbols or 100 levels maximum).

### Navigation

- Navigate to a symbol's declaration by selecting it.
- Automatically reveal the active symbol in the outline.
- Navigate between visible symbols using the next and previous controls.
- Show symbol references using VS Code's native References view.
- Show call hierarchy using VS Code's native Call Hierarchy view.
- Multi-selection of symbols using `Ctrl` and `Shift` clicks.

### Keyboard navigation

**Filter:**

- `Enter` — move focus to the first visible symbol.
- `Up` / `Down arrows` — move focus to the selected symbol or the first visible symbol.
- `Shift + Up` / `Shift + Down arrows` — browse filter history.
- `Escape` — clear the filter.

**Outline:**

- `Up` / `Down arrows` — move focus between visible symbols without navigating the editor.
- `Right arrow` — navigate to the focused symbol in the editor and transfer focus to it.
- `Enter` — activate the focused symbol.
- `Escape` or `Shift + Tab` — return focus to the filter.
- Typing — return focus to the filter and insert the typed character at the current cursor position.
- `Backspace` or `Delete` — return focus to the filter and edit its contents.

Keyboard focus moves between symbols independently of editor navigation.

### Search and filtering

- Live filtering of symbols by name (default).
- Case-insensitive matching.
- Preserve matching parent symbols and promote matching descendants of non-matching parents.
- Show the original parent name when a matching descendant is promoted.
- Three search modes:
  - **Substring (default):** Lists prefix matches before other substring matches.
  - **Fuzzy:** Matches characters in sequence, even when they aren't adjacent. For example, `gpr` can match `getProductReady`. Results are ranked by relevance.
  - **Regex:** Supports JavaScript regular expression syntax.
- Regular expression matching runs in a separate Web Worker with a time limit.
- Include or exclude additional symbol details, such as function parameters.
- Navigate between visible search results.
- Persistent search-mode and display preferences.

### Implementation details

By default, Seagull hides local variables and constants inside functions, methods, and constructors, promoting their descendants in the outline.

The **Show all implementation details** toolbar button temporarily reveals these hidden symbols.

The `seagull.hidePropertiesAndFields` setting additionally controls whether properties and fields inside callable scopes are hidden when implementation details are hidden.

This allows the outline to remain focused on the higher-level structure of the code without losing the ability to inspect implementation details when needed.

### Filter history

- Automatically record previous searches.
- Enable or disable history recording.
- Browse saved searches using `Shift + Up` / `Shift + Down arrows`.
- Select a previous search from the filter history popup.
- Delete individual entries or clear all entries.
- Configure the maximum number of entries (10–999).
- Default maximum: 50 entries.

![Seagull filter history](media/seagull-filter.webp)

Filter history is stored in VS Code's workspace state, managed by VS Code. It is not written to the project directory or workspace `settings.json`.

Only filter queries are recorded. Seagull does not record the source code or symbols displayed in the outline as part of this history.

Disabling history stops new queries from being recorded but preserves existing entries. To remove them, use **Clear all** in the filter history popup.

### Selection and actions

Right-click a symbol to access its context menu:

- Copy Symbol Name(s).
- Copy Qualified Name(s).
- Show References.
- Show Call Hierarchy (available for functions, methods, and constructors).

Multiple symbols can be selected using `Ctrl` and `Shift` clicks. Copy actions support multiple selections. Navigation actions operate on the symbol whose context menu was opened.

## Configuration

**Seagull** provides the following workspace settings:

| Setting                           | Default   | Description                                                                                |
| --------------------------------- | --------- | ------------------------------------------------------------------------------------------ |
| `seagull.categoryOrder`           | See below | Controls the priority of symbol categories in the outline.                                 |
| `seagull.hidePropertiesAndFields` | `false`   | Hides properties and fields inside callable scopes when implementation details are hidden. |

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

### Adding the default settings

When Seagull is first activated in a workspace that does not already have both settings configured, it offers to add the default settings to the workspace configuration.

The offer is made at most once. Any response, including closing the notification, counts as a response. The offer will not appear again in other workspaces.

Select **Add settings** to insert the defaults, or **No thanks** to leave the workspace settings unchanged.

The offer is made only once. Closing the notification also counts as a response.

To add the settings later, edit the workspace configuration file manually (e.g., `.vscode/settings.json`) and include the following:

```json
{
    "seagull.categoryOrder": [
        "functions",
        "events",
        "classes",
        "interfaces",
        "types",
        "namespaces",
        "variables",
        "constants",
        "data",
        "other"
    ],
    "seagull.hidePropertiesAndFields": false
}
```

These are already the default values used by Seagull. Adding them to workspace settings simply makes them explicit and available for customization.

Other preferences, including implementation detail visibility, search modes, display options, and filter history, are persisted automatically in VS Code's workspace state rather than written to `settings.json`.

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