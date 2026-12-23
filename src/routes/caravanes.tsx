import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { compressImage } from "@/lib/image";
import { submitInscription } from "@/lib/inscriptions.functions";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import {
  Bus,
  MapPin,
  Calendar,
  CreditCard,
  Search,
  CheckCircle2,
  Clock,
  XCircle,
  Loader2,
  QrCode,
} from "lucide-react";

export const Route = createFileRoute("/caravanes")({
  head: () => ({
    meta: [
      { title: "Caravanes · AERT–UAM" },
      {
        name: "description",
        content: "Inscris-toi aux caravanes organisées par l'AERT–UAM entre l'UAM et Thiès.",
      },
      { property: "og:title", content: "Caravanes AERT–UAM" },
      { property: "og:description", content: "Voyager entre UAM et Thiès, en toute simplicité." },
    ],
  }),
  component: CaravanesPublic,
});

type Caravane = {
  id: string;
  titre: string;
  trajet: string;
  date_depart: string;
  lieu_depart: string;
  prix: number;
  places_total: number;
  numero_wave: string | null;
  numero_om: string | null;
  lien_paiement: string | null;
  description: string | null;
};

function CaravanesPublic() {
  const [items, setItems] = useState<Caravane[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let ignore = false;
    async function load() {
      const { data, error } = await supabase
        .from("caravanes")
        .select("*")
        .eq("status", "ouverte")
        .order("date_depart");
      if (!ignore) {
        if (error) toast.error(error.message);
        setItems((data ?? []) as Caravane[]);
        setLoading(false);
      }
    }
    load();

    const timer = setInterval(() => document.visibilityState === "visible" && load(), 60000);

    return () => {
      ignore = true;
      clearInterval(timer);
    };
  }, []);

  return (
    <div className="container-prose py-16">
      <header className="max-w-2xl">
        <div className="text-xs uppercase tracking-[0.2em] text-gold">Caravanes</div>
        <h1 className="font-display text-4xl md:text-5xl text-primary mt-2">
          Voyager entre l'UAM et Thiès
        </h1>
        <p className="text-muted-foreground mt-3">
          Inscris-toi à une caravane organisée par l'AERT–UAM. Bagages pris en charge, départ
          groupé, paiement mobile puis validation par le bureau.
        </p>
      </header>

      {items.length > 0 && <LookupCard />}

      <div className="mt-10 grid md:grid-cols-2 gap-4">
        {items.map((c) => (
          <article
            key={c.id}
            className="rounded-2xl border border-border bg-card p-6 flex flex-col"
          >
            <div className="flex items-start justify-between">
              <h2 className="font-display text-2xl text-primary">{c.titre}</h2>
              <span className="text-xs bg-gold/15 text-gold-foreground border border-gold/30 px-2 py-1 rounded-full">
                {c.prix} FCFA
              </span>
            </div>
            <ul className="mt-4 space-y-2 text-sm text-foreground/80">
              <li className="flex items-center gap-2">
                <Bus className="h-4 w-4 text-primary" /> {c.trajet}
              </li>
              <li className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-primary" /> {c.lieu_depart}
              </li>
              <li className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-primary" />{" "}
                {new Date(c.date_depart).toLocaleString("fr-FR", {
                  dateStyle: "full",
                  timeStyle: "short",
                })}
              </li>
            </ul>
            {c.description && <p className="mt-3 text-sm text-muted-foreground">{c.description}</p>}
            <div className="mt-auto pt-5">
              <InscriptionDialog caravane={c} />
            </div>
          </article>
        ))}
        {items.length === 0 && (
          <div className="md:col-span-2 text-sm text-muted-foreground rounded-md border border-dashed border-border p-10 text-center flex flex-col items-center justify-center gap-2">
            {loading ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" />
                Chargement…
              </>
            ) : (
              "Aucune caravane ouverte pour le moment. Reviens bientôt !"
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function InscriptionDialog({ caravane }: { caravane: Caravane }) {
  const [open, setOpen] = useState(false);
  const [nom, setNom] = useState("");
  const [tel, setTel] = useState("");
  const [email, setEmail] = useState("");
  const [filiere, setFiliere] = useState("");
  const [bagages, setBagages] = useState(1);

  const [txRef, setTxRef] = useState("");
  const [preuve, setPreuve] = useState<File | null>(null);
  const [step, setStep] = useState<"infos" | "preuve">("infos");
  const [loading, setLoading] = useState(false);

  const send = useServerFn(submitInscription);
  const navigate = useNavigate();

  // « Payer » ouvre le compte marchand dans un nouvel onglet ; la fenêtre
  // d'envoi de la capture attend derrière.
  // Les places sont vérifiées AVANT d'envoyer l'étudiant payer.
  async function pay(e: React.FormEvent) {
    e.preventDefault();
    // Onglet ouvert tout de suite, sinon le navigateur le bloque après l'attente
    const tab = window.open("", "_blank");
    const { data: left, error } = await supabase.rpc("places_restantes", {
      _caravane: caravane.id,
    });
    if (error || !left) {
      tab?.close();
      toast.error(error ? "Vérification impossible, réessaie." : "La caravane est complète.");
      return;
    }
    if (tab) {
      tab.opener = null;
      tab.location.href = caravane.lien_paiement!;
    }
    setStep("preuve");
  }

  async function confirmPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!preuve) return;
    setLoading(true);
    const form = new FormData();
    Object.entries({
      caravane_id: caravane.id,
      nom_complet: nom,
      telephone: tel,
      email,
      filiere,
      bagages: String(bagages),
      reference_transaction: txRef,
    }).forEach(([k, v]) => form.append(k, v));
    try {
      form.append("preuve", await compressImage(preuve));
      const res = await send({ data: form });
      if (!res.id) {
        toast.error(res.error);
        return;
      }
      toast.success("Preuve envoyée ! Ton billet sera activé après vérification.");
      setOpen(false);
      navigate({ to: "/billet/$id", params: { id: res.id } });
    } catch {
      toast.error("Envoi impossible. Vérifie tes informations et ta capture (JPG ou PNG).");
    } finally {
      setLoading(false);
    }
  }

  if (!caravane.lien_paiement) {
    return (
      <Button className="w-full" disabled>
        Paiement bientôt disponible
      </Button>
    );
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button className="w-full">S'inscrire</Button>
      </DialogTrigger>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {step === "infos" ? "S'inscrire à la caravane" : "Confirmer ton paiement"}
          </DialogTitle>
        </DialogHeader>
        {step === "infos" ? (
          <form onSubmit={pay} className="space-y-3">
            <div>
              <Label>Nom complet</Label>
              <Input required minLength={2} maxLength={120} value={nom} onChange={(e) => setNom(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Téléphone</Label>
                <Input
                  required
                  type="tel"
                  minLength={7}
                  maxLength={20}
                  value={tel}
                  onChange={(e) => setTel(e.target.value)}
                  placeholder="77 000 00 00"
                />
              </div>
              <div>
                <Label>Bagages</Label>
                <Input
                  required
                  type="number"
                  min={1}
                  max={20}
                  value={bagages}
                  onChange={(e) => setBagages(+e.target.value)}
                />
              </div>
            </div>
            <div>
              <Label>Email (optionnel)</Label>
              <Input type="email" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div>
              <Label>Filière (optionnel)</Label>
              <Input maxLength={120} value={filiere} onChange={(e) => setFiliere(e.target.value)} />
            </div>
            <div className="rounded-md border border-gold/40 bg-gold/5 p-3 text-xs flex items-start gap-2">
              <CreditCard className="h-4 w-4 mt-0.5 text-primary shrink-0" />
              <span>
                Paie <strong>{caravane.prix} FCFA</strong>, fais une capture d'écran de la
                confirmation, puis reviens ici pour l'envoyer.
              </span>
            </div>
            <Button type="submit" className="w-full">
              Payer {caravane.prix} FCFA
            </Button>
          </form>
        ) : (
          <form onSubmit={confirmPayment} className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Montant à payer : <strong>{caravane.prix} FCFA</strong>.{" "}
              <a
                href={caravane.lien_paiement}
                target="_blank"
                rel="noopener noreferrer"
                className="underline text-primary"
              >
                Ouvrir la page de paiement
              </a>
            </p>
            <div>
              <Label>Capture d'écran du paiement</Label>
              <Input
                required
                type="file"
                accept="image/jpeg,image/png"
                onChange={(e) => setPreuve(e.target.files?.[0] ?? null)}
              />
            </div>
            <div>
              <Label>Numéro de transaction</Label>
              <Input
                required
                minLength={6}
                maxLength={80}
                value={txRef} onChange={(e) => setTxRef(e.target.value)}
              />
              <p className="text-xs text-muted-foreground mt-1">
                Recopie-le exactement depuis le reçu de ton paiement.
              </p>
            </div>
            <Button type="submit" disabled={loading || !preuve || txRef.replace(/[^A-Za-z0-9]/g, "").length < 6} className="w-full">
              {loading ? "Envoi…" : "Confirmer mon paiement"}
            </Button>
            <Button type="button" variant="ghost" className="w-full" onClick={() => setStep("infos")}>
              Modifier mes informations
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

type LookupResult = {
  id: string;
  reference: string;
  nom_complet: string;
  statut: string;
  caravane_titre: string;
  caravane_trajet: string;
  caravane_date: string;
  bus_nom: string | null;
  bus_numero: number | null;
  bus_status: string | null;
};

function LookupCard() {
  const [ref, setRef] = useState("");
  const [tel, setTel] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<LookupResult | null>(null);
  const [searched, setSearched] = useState(false);

  async function search(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setSearched(false);
    const { data, error } = await supabase.rpc("lookup_inscription", {
      _reference: ref,
      _telephone: tel,
    });
    setLoading(false);
    setSearched(true);
    if (error) {
      toast.error(error.message);
      setResult(null);
      return;
    }
    const row = (data as LookupResult[] | null)?.[0] ?? null;
    setResult(row);
  }

  const statutInfo = result
    ? result.statut === "valide"
      ? { icon: CheckCircle2, label: "Validée", cls: "text-emerald-600" }
      : result.statut === "refuse"
        ? { icon: XCircle, label: "Refusée", cls: "text-destructive" }
        : { icon: Clock, label: "En attente de validation", cls: "text-amber-600" }
    : null;

  return (
    <section className="mt-10 rounded-2xl border border-border bg-card p-6">
      <div className="flex items-center gap-2 text-primary">
        <Search className="h-4 w-4" />
        <h2 className="font-display text-xl">Vérifier mon inscription & mon car</h2>
      </div>
      <p className="text-sm text-muted-foreground mt-1">
        Entre ta référence et ton numéro de téléphone pour voir le statut et le car qui te sera
        attribué.
      </p>
      <form onSubmit={search} className="mt-4 grid sm:grid-cols-[1fr_1fr_auto] gap-3">
        <Input
          placeholder="Référence (ex. CRV-26-0000)"
          value={ref}
          onChange={(e) => setRef(e.target.value)}
          required
        />
        <Input
          placeholder="Téléphone"
          value={tel}
          onChange={(e) => setTel(e.target.value)}
          required
        />
        <Button type="submit" disabled={loading}>
          {loading ? "..." : "Vérifier"}
        </Button>
      </form>

      {searched && !result && (
        <div className="mt-4 text-sm text-muted-foreground rounded-md border border-dashed border-border p-4">
          Aucune inscription trouvée avec ces informations.
        </div>
      )}

      {result && statutInfo && (
        <div className="mt-5 grid sm:grid-cols-2 gap-3">
          <div className="rounded-lg border border-border p-4">
            <div className="text-xs uppercase tracking-wider text-muted-foreground">Référence</div>
            <div className="font-display text-xl text-primary">{result.reference}</div>
            <div className="text-sm mt-1">{result.nom_complet}</div>
            <div className={`mt-2 inline-flex items-center gap-1 text-sm ${statutInfo.cls}`}>
              <statutInfo.icon className="h-4 w-4" /> {statutInfo.label}
            </div>
            {result.statut !== "refuse" && (
              <Button asChild size="sm" className="mt-3 w-full">
                <Link to="/billet/$id" params={{ id: result.id }}>
                  <QrCode className="mr-1.5 h-4 w-4" /> Voir mon billet
                </Link>
              </Button>
            )}
          </div>
          <div className="rounded-lg border border-border p-4">
            <div className="text-xs uppercase tracking-wider text-muted-foreground">Caravane</div>
            <div className="font-medium">{result.caravane_titre}</div>
            <div className="text-sm text-foreground/80 flex items-center gap-1 mt-1">
              <Bus className="h-3.5 w-3.5" /> {result.caravane_trajet}
            </div>
            <div className="text-sm text-foreground/80 flex items-center gap-1">
              <Calendar className="h-3.5 w-3.5" />{" "}
              {new Date(result.caravane_date).toLocaleString("fr-FR", {
                dateStyle: "long",
                timeStyle: "short",
              })}
            </div>
          </div>
          <div className="sm:col-span-2 rounded-lg border border-gold/40 bg-gold/5 p-4">
            <div className="text-xs uppercase tracking-wider text-muted-foreground">Ton car</div>
            {result.bus_nom ? (
              <div className="mt-1 flex items-center gap-2 text-primary">
                <Bus className="h-5 w-5" />
                <span className="font-display text-lg">{result.bus_nom}</span>
                <span className="text-xs text-muted-foreground">(N°{result.bus_numero})</span>
              </div>
            ) : (
              <div className="mt-1 text-sm text-muted-foreground">
                {result.statut === "valide"
                  ? "Aucun car attribué pour le moment, contacte le bureau."
                  : "Le car te sera attribué dès la validation de ton paiement par le bureau."}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
