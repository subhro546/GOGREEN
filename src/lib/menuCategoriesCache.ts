"use client";

export interface MenuCategory {
  name: string;
  image: string;
  tag: string;
  subcategories: string[];
}

let cachedCategories: MenuCategory[] | null = null;
let inflightPromise: Promise<MenuCategory[]> | null = null;

export async function fetchMenuCategoriesCached(): Promise<MenuCategory[]> {
  if (cachedCategories) {
    return cachedCategories;
  }
  if (inflightPromise) {
    return inflightPromise;
  }

  inflightPromise = (async () => {
    for (let attempt = 0; attempt <= 2; attempt++) {
      try {
        const res = await fetch("/api/categories/menu");
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data)) {
            cachedCategories = data as MenuCategory[];
            return cachedCategories;
          }
        }
      } catch {
        if (attempt < 2) {
          await new Promise((resolve) => setTimeout(resolve, 500 * Math.pow(2, attempt)));
        }
      }
    }
    return [];
  })().finally(() => {
    inflightPromise = null;
  });

  return inflightPromise;
}
