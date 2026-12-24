/*
 * Copyright (c) 2026 Somsubhra Daw
 * SPDX-License-Identifier: Elastic-2.0
 * Use of this source code is governed by the Elastic License 2.0
 * that can be found in the LICENSE file.
 */

/**
 * Directory Data — Single source of truth for all semesters, papers, notes, and PYQs.
 *
 * HOW TO ADD YOUR REAL FILES:
 *   1. Put PDFs inside a folder like `files/sem1/` and set `url: "files/sem1/unit1.pdf"`,
 *      OR paste a Google Drive / OneDrive share link as `url: "https://..."`.
 *   2. Remove `sample: true` once you replace a placeholder item with a real link.
 *   3. Edit each paper's `name` to match your exact syllabus title.
 */

window.DIRECTORY_DATA = [
  {
    id: "sem-1",
    title: "1st Semester",
    papers: [
      {
        code: "BSC-M102",
        name: "Mathematics",
        notes: [
          {
            title: "Module 1 — Lecture Notes",
            tag: "Module 1",
            format: "PDF",
            url: "",
            sample: true,
          },
          {
            title: "Module 2 — Solved Examples",
            tag: "Module 2",
            format: "PDF",
            url: "",
            sample: true,
          },
          {
            title: "Formula Sheet & Revision Notes",
            tag: "Revision",
            format: "PDF",
            url: "",
            sample: true,
          },
        ],
        pyqs: [
          {
            title: "2025 End-Semester Question Paper",
            tag: "2025",
            format: "PDF",
            url: "",
            sample: true,
          },
          {
            title: "2024 End-Semester Question Paper",
            tag: "2024",
            format: "PDF",
            url: "",
            sample: true,
          },
        ],
      },
      {
        code: "BSC-PH105",
        name: "Physics",
        notes: [
          {
            title: "Module 1 — Lecture Notes",
            tag: "Module 1",
            format: "PDF",
            url: "",
            sample: true,
          },
          {
            title: "Module 2 — Derivations & Short Notes",
            tag: "Module 2",
            format: "PDF",
            url: "",
            sample: true,
          },
        ],
        pyqs: [
          {
            title: "2025 End-Semester Question Paper",
            tag: "2025",
            format: "PDF",
            url: "",
            sample: true,
          },
          {
            title: "2024 End-Semester Question Paper",
            tag: "2024",
            format: "PDF",
            url: "",
            sample: true,
          },
        ],
      },
      {
        code: "ESC-ME102",
        name: "Mechanical Engineering",
        notes: [
          {
            title: "Unit 1 — Theory & Diagrams",
            tag: "Unit 1",
            format: "PDF",
            url: "",
            sample: true,
          },
          {
            title: "Unit 2 — Practice Sheets & Notes",
            tag: "Unit 2",
            format: "PDF",
            url: "",
            sample: true,
          },
        ],
        pyqs: [
          {
            title: "2025 End-Semester Question Paper",
            tag: "2025",
            format: "PDF",
            url: "",
            sample: true,
          },
          {
            title: "2024 End-Semester Question Paper",
            tag: "2024",
            format: "PDF",
            url: "",
            sample: true,
          },
        ],
      },
      {
        code: "ESC-EE101",
        name: "Electrical Engineering",
        notes: [
          {
            title: "Module 1 — Circuit Fundamentals Notes",
            tag: "Module 1",
            format: "PDF",
            url: "",
            sample: true,
          },
          {
            title: "Module 2 — Theorems & Numericals",
            tag: "Module 2",
            format: "PDF",
            url: "",
            sample: true,
          },
        ],
        pyqs: [
          {
            title: "2025 End-Semester Question Paper",
            tag: "2025",
            format: "PDF",
            url: "",
            sample: true,
          },
          {
            title: "2024 End-Semester Question Paper",
            tag: "2024",
            format: "PDF",
            url: "",
            sample: true,
          },
        ],
      },
    ],
  },
];
