import { prisma } from "../../lib/prisma";
import { Prisma } from "@prisma/client";
import ProductCard from "../../../components/Productcard";
import Navbar from "../../../components/Navbar";
import Footer from "../../../components/Footer";
import ShopSidebar from "../../../components/ShopSidebar";
import ShopFilterHeader from "../../../components/ShopFilterHeader";

export const dynamic = 'force-dynamic';

export default async function ShopPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; subcategory?: string; search?: string; sort?: string; stock?: string }>;
}) {
  const resolvedParams = await searchParams;
  const category = resolvedParams.category;
  const subcategory = resolvedParams.subcategory;
  const search = resolvedParams.search;
  const sort = resolvedParams.sort || "newest";
  const stockOnly = resolvedParams.stock === "true";
  
  // Build category → subcategory tree for sidebar
  const allProducts = await prisma.product.findMany({
    select: { category: true, subcategory: true },
    distinct: ["category", "subcategory"],
    orderBy: [{ category: "asc" }, { subcategory: "asc" }],
  });

  const categoryTree: { name: string; subcategories: string[] }[] = [];
  const catMap = new Map<string, string[]>();
  for (const p of allProducts) {
    if (!catMap.has(p.category)) catMap.set(p.category, []);
    if (p.subcategory && p.subcategory.trim() !== "") {
      const subs = catMap.get(p.category)!;
      if (!subs.includes(p.subcategory)) subs.push(p.subcategory);
    }
  }
  for (const [catName, subs] of catMap) {
    categoryTree.push({ name: catName, subcategories: subs.sort() });
  }
  categoryTree.sort((a, b) => a.name.localeCompare(b.name));

  // Resolve canonical matching names for display and exact highlighting
  const canonicalCategory = category && category.trim()
    ? categoryTree.find(
        (c) => c.name.toLowerCase().trim() === category.toLowerCase().trim()
      )?.name || category.trim()
    : null;

  const canonicalSubcategory = subcategory && subcategory.trim()
    ? categoryTree
        .flatMap((c) => c.subcategories)
        .find((s) => s.toLowerCase().trim() === subcategory.toLowerCase().trim()) || subcategory.trim()
    : null;

  // Build query where filter with case-insensitive and whitespace-tolerant matching
  const where: Prisma.ProductWhereInput = {};
  if (category && category.trim()) {
    where.category = {
      equals: category.trim(),
      mode: "insensitive"
    };
  }
  if (subcategory && subcategory.trim()) {
    where.subcategory = {
      equals: subcategory.trim(),
      mode: "insensitive"
    };
  }
  if (search) {
    where.OR = [
      { name: { contains: search, mode: "insensitive" } },
      { description: { contains: search, mode: "insensitive" } }
    ];
  }
  if (stockOnly) {
    where.stock = { gt: 0 };
  }

  // Sorting
  let orderBy: Prisma.ProductOrderByWithRelationInput = { createdAt: "desc" };
  if (sort === "price-asc") {
    orderBy = { price: "asc" };
  } else if (sort === "price-desc") {
    orderBy = { price: "desc" };
  } else if (sort === "newest") {
    orderBy = { createdAt: "desc" };
  }

  const products = await prisma.product.findMany({
    where,
    orderBy,
  });

  const displayTitle = canonicalSubcategory 
    ? canonicalSubcategory 
    : canonicalCategory 
      ? canonicalCategory 
      : 'Our Plants';

  return (
    <>
      <Navbar />
      <main className="flex-1 pt-24 pb-16 min-h-screen bg-transparent">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          
          <div className="flex flex-col md:flex-row md:items-end justify-between mb-12 gap-6 border-b border-brand/10 pb-8">
            <div>
              <h1 className="text-4xl md:text-5xl font-heading font-bold text-brand-secondary italic mb-4">
                {displayTitle}
              </h1>
              <p className="text-text-dark max-w-2xl">
                {canonicalSubcategory
                  ? `Showing all ${canonicalSubcategory} plants${canonicalCategory ? ` in ${canonicalCategory}` : ''}.`
                  : canonicalCategory
                    ? `Browse all plants in the ${canonicalCategory} category.`
                    : 'Browse our entire collection of healthy, beautiful plants carefully curated for your home and office.'}
              </p>
            </div>
          </div>

          {/* Filter & Search Header */}
          <ShopFilterHeader />

          <div className="flex flex-col md:flex-row gap-8">
            <ShopSidebar
              categoryTree={categoryTree}
              activeCategory={canonicalCategory}
              activeSubcategory={canonicalSubcategory}
            />

            {/* Product Grid */}
            <div className="flex-1">
              {products.length === 0 ? (
                <div className="text-center py-20 bg-white rounded-2xl border border-brand/5 shadow-sm">
                  <span className="text-4xl mb-4 block">🌵</span>
                  <h3 className="text-xl font-bold text-brand-secondary">No plants found</h3>
                  <p className="text-text-dark/60 mt-2">Try adjusting your filters.</p>
                </div>
              ) : (
                <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-6">
                  {products.map((product) => (
                    <ProductCard
                      key={product.id}
                      {...product}
                      description={product.description ?? undefined}
                      isSlider={true}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>

        </div>
      </main>
      <Footer />
    </>
  );
}
