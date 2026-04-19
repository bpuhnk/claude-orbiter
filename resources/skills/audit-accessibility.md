---
name: audit-accessibility
description: Accessibility audit scanning instructions for audit agents
version: 1
role: scan-agent
tags: audit, accessibility, scan
---

## Accessibility Audit

Review the assigned UI code for accessibility issues per WCAG 2.2. Check for:

### Semantic HTML & ARIA
- Missing or incorrect ARIA roles, labels, and descriptions
- Interactive elements missing accessible names (buttons with only icons)
- Non-semantic elements used for interactive purposes (div with onClick)
- Missing landmark roles (nav, main, aside, header, footer)
- aria-hidden on focusable elements

### Keyboard Navigation
- Interactive elements not reachable via Tab key
- Missing focus indicators on focusable elements
- Focus traps (dialogs/modals that don't manage focus correctly)
- Missing keyboard shortcuts for common actions
- Focus order that doesn't match visual order

### Color & Contrast
- Text color contrast below WCAG AA minimums (4.5:1 normal, 3:1 large)
- Information conveyed by color alone (no text/icon alternative)
- Insufficient contrast on interactive element borders and states

### Forms & Inputs
- Form inputs missing associated labels
- Missing error messages or validation feedback
- Form submissions without keyboard support
- Missing required field indicators

### Dynamic Content
- Dynamic content updates not announced to screen readers (missing aria-live)
- Loading states not communicated to assistive technology
- Toast/notification messages not in an aria-live region
- Route changes not announced in SPAs

### Images & Media
- Images missing alt text
- Decorative images not hidden from screen readers
- Complex images/charts missing long descriptions

Focus on issues that prevent users with disabilities from using the application. Test against WCAG 2.2 Level AA criteria. Provide the component/element, file path, and specific WCAG criterion violated.
