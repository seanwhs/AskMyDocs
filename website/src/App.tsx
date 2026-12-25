import React, { Suspense, lazy } from "react";
import { Routes, Route } from "react-router-dom";
import Layout from "./components/Layout";
import Home from "./pages/Home";
import Reader from "./pages/Reader";
import Tutorials from "./pages/Tutorials";
import Library from "./pages/Library";
import Tracker from "./pages/Tracker";
import Worksheet from "./pages/Worksheet";
import Downloads from "./pages/Downloads";
import Playground from "./pages/Playground";

// The 3D runtime (three + R3F + drei) is lazy-loaded so the reading route stays light.
const Game3D = lazy(() => import("./pages/Game3D"));

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Home />} />
        <Route path="/read" element={<Reader />} />
        <Route path="/tutorials" element={<Tutorials />} />
        <Route path="/playground" element={<Playground />} />
        <Route path="/game" element={<Suspense fallback={<div className="p-8 text-slate-500">Loading 3D lab runtime…</div>}><Game3D /></Suspense>} />
        <Route path="/library" element={<Library />} />
        <Route path="/tracker" element={<Tracker />} />
        <Route path="/worksheet" element={<Worksheet />} />
        <Route path="/downloads" element={<Downloads />} />
        <Route path="*" element={<div className="p-8"><h1 className="text-2xl font-bold text-navy">Page not found</h1><p className="mt-2 text-slate-600">Use the navigation above — the site is a single-page app served with a 404.html fallback on GitHub Pages.</p></div>} />
      </Route>
    </Routes>
  );
}
