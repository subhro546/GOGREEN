import Navbar from "../../components/Navbar";
import CategoryBar from "../../components/CategoryBar";
import CategoriesSection from "../../components/CategoriesSection";
import BannerCarouselSection from "../../components/BannerCarouselSection";
import FeaturedProducts from "../../components/FeaturedProducts";
import PromoGrid from "../../components/PromoGrid";
import TestimonialSection from "../../components/TestimonialSection";
import Footer from "../../components/Footer";

export const revalidate = 3600;

export default function HomePage() {
  return (
    <>
      <Navbar />
      <CategoryBar />
      <main className="flex-1 flex flex-col">
        <CategoriesSection />
        <FeaturedProducts />
        <BannerCarouselSection />
        <PromoGrid />
        <TestimonialSection />
      </main>
      <Footer />
    </>
  );
}