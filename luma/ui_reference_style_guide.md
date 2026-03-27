# UI Style Guide (Based on Reference Mockup)

> Purpose: help you **recreate the same visual language** (clean cards + soft shadows + yellow/blue accents) in your app, without copying assets 1:1.

## 1) Overall Look & Feel
- **Background:** very light gray/near-white canvas with **soft abstract blobs** (low-contrast circles/ovals) to avoid a “flat” feel.
- **Surfaces:** white cards with **thin dark outline** + **soft drop shadow**.
- **Corners:** consistently rounded (medium-large).
- **Accents:** warm **yellow** for primary actions and progress, and **sky-blue** for selection/highlight states (tabs/pills).
- **Icon style:** simple, filled/rounded icons in a single color (mostly dark).

---

## 2) Design Tokens

### Colors (approx. from the image)
Use these as a starting palette; tweak slightly to match your brand.

- **Background**: `#F5F5F5`
- **Surface / Card**: `#FFFFFF`
- **Border / Outline**: `#1F1F1F` (use 10–25% opacity for subtle outlines)
- **Text Primary**: `#222222`
- **Text Secondary**: `#6B6B6B`
- **Primary (Yellow)**: `#F4D764`
- **Primary Hover/Pressed** (darker yellow): `#D7A05B`
- **Info/Selection (Blue)**: `#5EC6EA`
- **Muted Blue** (secondary highlight): `#4AB3D8` (optional)
- **Disabled/Divider**: `#E6E6E6`

**Usage rules**
- Yellow = **call-to-action** (Next, Started, key buttons, progress fill).
- Blue = **selected state** (active tab/pill, active menu item).
- Keep borders and text **neutral** (dark gray/black).

### Typography
The mockup looks like a modern geometric sans (you can use **Inter**, **SF Pro**, **Poppins**, or **Nunito**).

Suggested type scale:
- **H1 / Large title**: 20–24px, SemiBold
- **Section title**: 16–18px, SemiBold
- **Body**: 14–16px, Regular
- **Caption / Meta**: 12–13px, Regular/Medium

Line-height:
- Titles: 120–130%
- Body: 140–155%

### Spacing & Sizing
- **Base spacing unit:** 8px
- Common paddings: 12px, 16px, 24px
- Gaps between cards: 16–24px

### Radius
- **Cards:** 16px
- **Buttons / pills:** 10–12px
- **Small chips:** 8–10px

### Shadows
Use a subtle “lift” (don’t overdo blur/opacity):
- `0 6px 18px rgba(0,0,0,0.10)`
- `0 2px 6px rgba(0,0,0,0.08)` for smaller elements

### Borders
- Card outline: `1.5px solid rgba(0,0,0,0.6)` (or 2px at full opacity if you want the bold comic-like outline)
- Inputs: `1.5px solid rgba(0,0,0,0.35)` + stronger on focus.

---

## 3) Layout Principles
This UI uses a **card grid**: multiple independent widgets with consistent spacing and styling.

- Keep **cards modular**: each card has its own title/controls/content.
- Use **left-aligned text**, generous whitespace.
- Primary actions sit on the **right side** (e.g., “Next”) or as a strong CTA inside a card (“Started”).

---

## 4) Component Recipes

### A) Card (base container)
**Structure**
- Container: white background
- Border + shadow
- Optional header (title + icon)
- Body content

**Specs**
- Padding: 16–24px
- Radius: 16px
- Border: 1.5–2px
- Shadow: soft

### B) Primary Button (Yellow)
Used for “Next”, “Started”, confirm/check actions.
- Background: `#F4D764`
- Text/icon: `#222222`
- Border: 1.5–2px dark (slightly transparent)
- Shadow: small
- Radius: 10–12px
- Height: ~40–44px
- Pressed: darken to `#D7A05B` and reduce shadow.

### C) Secondary Button / Outline
Used for “Skip Now” style.
- Background: transparent
- Text: `#222222`
- Border: 1.5px rgba(0,0,0,0.4)
- Hover: light gray fill `#F2F2F2`

### D) Tabs / Pills (Blue Active)
Example: “Biography | Content”
- Inactive: white with border
- Active: blue fill `#5EC6EA`
- Radius: 10–12px
- Padding: 10–14px horizontal, 8–10px vertical
- Keep the tab group inside a small card header area.

### E) Progress Bar (Yellow Fill)
- Track: `#E6E6E6`
- Fill: `#F4D764`
- Height: 10–12px
- Radius: fully rounded
- Optionally show small circular step indicator above/near it.

### F) Video Lesson Card
Elements visible:
- Title (top-left)
- Thumbnail area (rounded rect)
- Author row (avatar + name + role)
- Small action icons (like/share)

**Specs**
- Thumbnail radius: 12px
- Author avatar: 28–32px circle
- Use muted meta text for role.

### G) Profile Chip (mentor card)
- Avatar circle on left
- Name + subtitle
- Can live in a white rounded card with border.

### H) Phone Input
- Country code chip on left (e.g., “+62”)
- Divider line
- Number field
- Same border/shadow language as cards.

### I) Numeric Keypad (Dial pad)
- Big digits in a clean grid
- Confirm button (yellow check) on bottom-right
- Keep spacing generous (16–20px).

### J) “Stats” Mini Bar
Example: points, streak, counts.
- Small icon + value
- Yellow underline/indicator line below.
- Keep icons monochrome.

---

## 5) Interaction Guidelines
- **Selected state**: blue fill or blue outline.
- **Primary action**: yellow always.
- **Hover/pressed**: reduce shadow slightly + darken background.
- **Focus** (accessibility): add a visible focus ring (e.g., `2px` blue glow).

---

## 6) Accessibility Checklist
- Ensure text contrast on yellow: use **dark text** (`#222`) (good).
- Minimum touch target: **44×44px**.
- Don’t rely on color alone for state (add icon/underline/bold).
- Provide labels for icons (tooltips or aria-labels).

---

## 7) Implementation Notes (Practical)
### Figma
1. Create **Color Styles** using tokens above.
2. Create **Component Set**: Card, Button (Primary/Secondary), Tabs, Progress.
3. Apply **Auto Layout** everywhere: padding 16px, gap 12–16px.
4. Save shadows/borders as effects + strokes.

### Flutter (example mapping)
- `Container` with `BoxDecoration`:
  - `color: Colors.white`
  - `borderRadius: BorderRadius.circular(16)`
  - `border: Border.all(color: Colors.black.withOpacity(0.4), width: 1.5)`
  - `boxShadow: [BoxShadow(blurRadius: 18, offset: Offset(0,6), color: Colors.black.withOpacity(0.10))]`

### Web (CSS quick tokens)
```css
:root{
  --bg:#F5F5F5;
  --surface:#FFFFFF;
  --text:#222222;
  --muted:#6B6B6B;
  --yellow:#F4D764;
  --yellow-pressed:#D7A05B;
  --blue:#5EC6EA;
  --divider:#E6E6E6;
  --r-card:16px;
  --r-pill:12px;
  --shadow:0 6px 18px rgba(0,0,0,.10);
  --border:1.5px solid rgba(0,0,0,.4);
}
.card{
  background:var(--surface);
  border-radius:var(--r-card);
  border:var(--border);
  box-shadow:var(--shadow);
  padding:16px;
}
.btn-primary{
  background:var(--yellow);
  border:var(--border);
  border-radius:var(--r-pill);
  padding:10px 14px;
}
```

---

## 8) What to Reuse vs What to Change
**Reuse (style language)**
- Card + outline + shadow system
- Yellow primary / blue active convention
- Rounded, friendly shapes and spacing

**Change (to make it yours)**
- Background blob shapes (create your own)
- Icon set (swap to your icon pack)
- Typography (choose a brand font)
- Illustration/thumbnail assets

---

## 9) Quick Build Checklist
- [ ] Set background to `#F5F5F5`
- [ ] Build a base **Card** component (radius 16, outline + shadow)
- [ ] Build **Primary Button** (yellow, dark text)
- [ ] Build **Tabs** (blue active pill)
- [ ] Build **Progress Bar** (yellow fill)
- [ ] Apply 8px spacing system across screens
