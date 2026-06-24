import { useState, useEffect, useRef } from "react";
import { Users, Plus, Pencil, Trash2, X, Check, Search, ClipboardList, CheckCircle2, RotateCcw, Bell, Clock, Settings } from "lucide-react";
import { supabase } from "./supabase";

const STATUS = ["Fazer pedidos", "Suporte", "Concluído"];
const KAS_INICIAIS    = ["Ioneide", "Mário", "Beatriz"];
const PREREQS_INICIAIS = ["Atendimento", "Preço", "Crédito", "Estoque"];

const statusStyle = {
  "Fazer pedidos": "bg-amber-100 text-amber-800 border-amber-200",
  "Suporte":       "bg-purple-100 text-purple-800 border-purple-200",
  "Concluído":     "bg-green-100 text-green-800 border-green-200",
};

function calcLembrete(horario) {
  if (!horario) return null;
  const [h, m] = horario.split(":").map(Number);
  const alvo = new Date(); alvo.setHours(h, m, 0, 0);
  const diff = (alvo - new Date()) / 60000;
  if (diff > 15) return { label: "No prazo",  cor: "bg-blue-100 text-blue-800 border-blue-200",       diff };
  if (diff >= 0) return { label: "No limite", cor: "bg-orange-100 text-orange-800 border-orange-200", diff };
  return           { label: "Em atraso", cor: "bg-red-100 text-red-800 border-red-200",           diff };
}

function formatDiff(diff) {
  const abs = Math.abs(Math.round(diff));
  const h = Math.floor(abs / 60), m = abs % 60;
  const t = h > 0 ? `${h}h ${m}min` : `${m}min`;
  return diff < 0 ? `${t} atrás` : `em ${t}`;
}

// snake_case (banco) → camelCase (app)
function dbToApp(a) {
  return {
    id:               a.id,
    cliente:          a.cliente || "",
    ka:               a.ka || "",
    status:           a.status || "Fazer pedidos",
    obs:              a.obs || "",
    horario:          a.horario || "",
    prerequisitos:    a.prerequisitos || [],
    valorPedido:      a.valor_pedido != null ? String(a.valor_pedido) : "",
    dataSuporteInicio:a.data_suporte_inicio || "",
  };
}

export default function App() {
  const [atividades,  setAtividades]  = useState([]);
  const [kas,         setKas]         = useState([]);
  const [prereqs,     setPrereqs]     = useState([]);
  const [carregando,  setCarregando]  = useState(true);
  const [agora,       setAgora]       = useState(new Date());
  const [aba,         setAba]         = useState("lista");

  const [filtroKA,     setFiltroKA]     = useState("Todos");
  const [filtroStatus, setFiltroStatus] = useState("Todos");
  const [busca,        setBusca]        = useState("");

  const [mostrarForm, setMostrarForm] = useState(false);
  const [editando,    setEditando]    = useState(null);
  const [modoCliente, setModoCliente] = useState("existente");
  const [form, setForm] = useState({ cliente:"", ka:"", status:STATUS[0], obs:"", horario:"", prerequisitos:[], valorPedido:"", dataSuporteInicio:"" });

  const [mostrarConfig,   setMostrarConfig]   = useState(false);
  const [editandoKAIdx,   setEditandoKAIdx]   = useState(null);
  const [editandoKAValor, setEditandoKAValor] = useState("");
  const [novoKA,          setNovoKA]          = useState("");
  const [novoPrereq,      setNovoPrereq]      = useState("");

  const notificadasRef = useRef(new Set());
  const [popup, setPopup] = useState(null);

  // ── Fetch helpers ────────────────────────────────────────────────
  async function fetchAtividades() {
    const { data } = await supabase.from("atividades").select("*").order("created_at", { ascending: false });
    if (data) setAtividades(data.map(dbToApp));
  }
  async function fetchKas() {
    const { data } = await supabase.from("kas").select("*").order("nome");
    if (data) setKas(data.map((k) => k.nome));
  }
  async function fetchPrereqs() {
    const { data } = await supabase.from("prereqs").select("*").order("nome");
    if (data) setPrereqs(data.map((p) => p.nome));
  }

  // ── Init + realtime ──────────────────────────────────────────────
  useEffect(() => {
    async function init() {
      // Atividades
      const { data: atvs } = await supabase.from("atividades").select("*").order("created_at", { ascending: false });
      setAtividades((atvs || []).map(dbToApp));

      // KAs — semeia iniciais se tabela vazia
      const { data: kasData } = await supabase.from("kas").select("*").order("nome");
      if (kasData?.length) { setKas(kasData.map((k) => k.nome)); }
      else { await supabase.from("kas").insert(KAS_INICIAIS.map((nome) => ({ nome }))); setKas(KAS_INICIAIS); }

      // Prereqs — semeia iniciais se tabela vazia
      const { data: preData } = await supabase.from("prereqs").select("*").order("nome");
      if (preData?.length) { setPrereqs(preData.map((p) => p.nome)); }
      else { await supabase.from("prereqs").insert(PREREQS_INICIAIS.map((nome) => ({ nome }))); setPrereqs(PREREQS_INICIAIS); }

      setCarregando(false);
    }
    init();

    // Realtime: qualquer mudança no banco reflete instantaneamente
    const ch = supabase.channel("carteira-changes")
      .on("postgres_changes", { event:"*", schema:"public", table:"atividades" }, fetchAtividades)
      .on("postgres_changes", { event:"*", schema:"public", table:"kas" },        fetchKas)
      .on("postgres_changes", { event:"*", schema:"public", table:"prereqs" },    fetchPrereqs)
      .subscribe();

    return () => supabase.removeChannel(ch);
  }, []);

  useEffect(() => {
    const t = setInterval(() => setAgora(new Date()), 30000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    atividades.forEach((a) => {
      if (!a.horario || a.status === "Concluído") return;
      const info = calcLembrete(a.horario);
      if (!info) return;
      const chave = `${a.id}-${a.horario}`;
      if (info.label === "No limite" && !notificadasRef.current.has(chave)) {
        notificadasRef.current.add(chave);
        setPopup({ nome: a.cliente, horario: a.horario });
      }
    });
  }, [agora, atividades]);

  // ── CRUD atividades ──────────────────────────────────────────────
  const clientesConhecidos = [...new Set(atividades.map((a) => a.cliente).filter(Boolean))].sort();

  function abrirNovo() {
    setForm({ cliente:"", ka:"", status:STATUS[0], obs:"", horario:"", prerequisitos:[], valorPedido:"", dataSuporteInicio:"" });
    setModoCliente(clientesConhecidos.length > 0 ? "existente" : "novo");
    setEditando(null); setMostrarForm(true);
  }
  function abrirEdicao(a) {
    setForm({ cliente:a.cliente, ka:a.ka, status:a.status, obs:a.obs, horario:a.horario, prerequisitos:a.prerequisitos, valorPedido:a.valorPedido, dataSuporteInicio:a.dataSuporteInicio });
    setModoCliente("novo"); setEditando(a.id); setMostrarForm(true);
  }

  async function salvarAtividade() {
    const cliente = form.cliente.trim(), ka = form.ka.trim();
    if (!cliente) return;
    if (ka && !kas.includes(ka)) await supabase.from("kas").insert({ nome: ka });
    const payload = {
      cliente, ka, status: form.status, obs: form.obs.trim(),
      horario: form.horario, prerequisitos: form.prerequisitos,
      valor_pedido: form.valorPedido ? parseFloat(form.valorPedido) : null,
      data_suporte_inicio: form.dataSuporteInicio || null,
    };
    if (editando) { await supabase.from("atividades").update(payload).eq("id", editando); }
    else          { await supabase.from("atividades").insert(payload); }
    setMostrarForm(false); setEditando(null);
  }

  async function remover(id) { await supabase.from("atividades").delete().eq("id", id); }
  async function mudarStatus(id, status) { await supabase.from("atividades").update({ status }).eq("id", id); }
  async function limparTudo() {
    if (!confirm("Apagar TODAS as atividades? Isso não pode ser desfeito.")) return;
    await supabase.from("atividades").delete().not("id", "is", null);
  }

  // ── CRUD KAs ─────────────────────────────────────────────────────
  async function renomearKA() {
    const novo = editandoKAValor.trim(), antigo = kas[editandoKAIdx];
    if (!novo || novo === antigo) { setEditandoKAIdx(null); return; }
    await supabase.from("kas").update({ nome: novo }).eq("nome", antigo);
    await supabase.from("atividades").update({ ka: novo }).eq("ka", antigo);
    setEditandoKAIdx(null); setEditandoKAValor("");
  }
  async function excluirKA(idx) {
    const ka = kas[idx];
    const n = atividades.filter((a) => a.ka === ka).length;
    if (n > 0 && !confirm(`"${ka}" tem ${n} atividade(s) vinculada(s). Ao excluir, ficarão sem KA. Continuar?`)) return;
    await supabase.from("kas").delete().eq("nome", ka);
    if (n > 0) await supabase.from("atividades").update({ ka: "" }).eq("ka", ka);
  }
  async function adicionarKA() {
    const n = novoKA.trim();
    if (!n || kas.includes(n)) return;
    await supabase.from("kas").insert({ nome: n }); setNovoKA("");
  }

  // ── CRUD Prereqs ─────────────────────────────────────────────────
  async function adicionarPrereq() {
    const n = novoPrereq.trim();
    if (!n || prereqs.includes(n)) return;
    await supabase.from("prereqs").insert({ nome: n }); setNovoPrereq("");
  }
  async function excluirPrereq(p) { await supabase.from("prereqs").delete().eq("nome", p); }

  // ── Derivados ────────────────────────────────────────────────────
  const filtradas = atividades.filter((a) =>
    (filtroKA === "Todos" || a.ka === filtroKA) &&
    (filtroStatus === "Todos" || a.status === filtroStatus) &&
    a.cliente.toLowerCase().includes(busca.toLowerCase())
  );
  const kanbanColunas = STATUS.map((s) => ({
    status: s,
    itens: atividades.filter((a) => a.status === s && (filtroKA === "Todos" || a.ka === filtroKA)),
  }));
  const totalFazer     = atividades.filter((a) => a.status === "Fazer pedidos").length;
  const totalConcluido = atividades.filter((a) => a.status === "Concluído").length;
  const totalSuporte   = atividades.filter((a) => a.status === "Suporte").length;
  const somaPedidos    = atividades
    .filter((a) => a.status === "Fazer pedidos" && a.valorPedido && (filtroKA === "Todos" || a.ka === filtroKA))
    .reduce((acc, a) => acc + parseFloat(a.valorPedido || 0), 0);
  const porKA = kas.map((k) => ({ ka: k, n: atividades.filter((a) => a.ka === k).length }));

  function diasEmSuporte(dataInicio) {
    if (!dataInicio) return null;
    const inicio = new Date(dataInicio + "T00:00:00");
    const hoje = new Date(); hoje.setHours(0,0,0,0);
    return Math.floor((hoje - inicio) / 86400000);
  }

  // ── Tela de carregamento ─────────────────────────────────────────
  if (carregando) return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center">
      <p className="text-slate-400 text-sm animate-pulse">Conectando ao banco de dados...</p>
    </div>
  );

  // ── Render ───────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-6 text-slate-800">
      <div className="max-w-5xl mx-auto">

        {/* Popup lembrete */}
        {popup && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-2xl p-6 max-w-sm w-full shadow-xl text-center">
              <div className="w-12 h-12 bg-orange-100 rounded-full flex items-center justify-center mx-auto mb-3">
                <Bell className="text-orange-500" size={24} />
              </div>
              <h2 className="font-bold text-lg mb-1">Lembrete!</h2>
              <p className="text-slate-600 text-sm mb-1">Atividade de <span className="font-semibold">{popup.nome}</span></p>
              <p className="text-orange-600 font-medium mb-4">Faltam menos de 15 minutos — {popup.horario}</p>
              <button onClick={() => setPopup(null)} className="w-full py-2 bg-slate-800 text-white rounded-lg text-sm font-medium hover:bg-slate-900">Ok, entendido</button>
            </div>
          </div>
        )}

        {/* Cabeçalho */}
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <div className="bg-slate-800 text-white p-2 rounded-lg"><Users size={20} /></div>
            <div>
              <h1 className="text-lg sm:text-xl font-bold leading-tight">Carteira de Clientes</h1>
              <p className="text-xs text-slate-400">Sincronizado em tempo real</p>
            </div>
          </div>
          <button onClick={() => setMostrarConfig(true)} className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition" title="Configurações">
            <Settings size={18} />
          </button>
        </div>

        {/* Abas + botão */}
        <div className="flex items-center justify-between mb-5">
          <div className="flex gap-1 bg-slate-100 p-1 rounded-lg">
            <button onClick={() => setAba("lista")}
              className={`px-3 py-1.5 text-sm font-medium rounded-md transition ${aba==="lista" ? "bg-white text-slate-800 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}>Lista</button>
            <button onClick={() => setAba("kanban")}
              className={`px-3 py-1.5 text-sm font-medium rounded-md transition ${aba==="kanban" ? "bg-white text-slate-800 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}>Kanban</button>
          </div>
          <button onClick={abrirNovo} className="flex items-center gap-1.5 bg-slate-800 hover:bg-slate-900 text-white text-sm font-medium px-3 py-2 rounded-lg">
            <Plus size={16} /> Nova atividade
          </button>
        </div>

        {/* Resumo */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-4">
          <div className="bg-white rounded-xl border border-slate-200 p-3">
            <p className="text-xs text-green-600 flex items-center gap-1"><CheckCircle2 size={13} /> Concluído</p>
            <p className="text-2xl font-bold text-green-600">{totalConcluido}</p>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-3">
            <p className="text-xs text-amber-600 flex items-center gap-1"><ClipboardList size={13} /> Fazer pedidos</p>
            <p className="text-2xl font-bold text-amber-600">{totalFazer}</p>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-3">
            <p className="text-xs text-purple-600 flex items-center gap-1"><Bell size={13} /> Suporte</p>
            <p className="text-2xl font-bold text-purple-600">{totalSuporte}</p>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-3">
            <p className="text-xs text-slate-400">Total de atividades</p>
            <p className="text-2xl font-bold">{atividades.length}</p>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-3">
            <p className="text-xs text-blue-600 flex items-center gap-1 flex-wrap">
              💰 Valor total pedidos {filtroKA !== "Todos" && <span className="font-semibold">· {filtroKA}</span>}
            </p>
            <p className="text-2xl font-bold text-blue-600">
              {somaPedidos.toLocaleString("pt-BR", { style:"currency", currency:"BRL" })}
            </p>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-3">
            <p className="text-xs text-slate-400 mb-1">Atividades por KA</p>
            <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-xs">
              {porKA.map((p) => <span key={p.ka} className="text-slate-600">{p.ka}: <b>{p.n}</b></span>)}
            </div>
          </div>
        </div>

        {/* Filtro KA Kanban */}
        {aba === "kanban" && (
          <div className="flex items-center gap-2 mb-4">
            <label className="text-xs font-medium text-slate-500">Filtrar por KA</label>
            <select value={filtroKA} onChange={(e) => setFiltroKA(e.target.value)}
              className="px-3 py-1.5 text-sm rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-slate-300">
              <option>Todos</option>
              {kas.map((k) => <option key={k}>{k}</option>)}
            </select>
          </div>
        )}

        {/* ── VIEW KANBAN ── */}
        {aba === "kanban" && (
          <div className="flex gap-4 overflow-x-auto pb-4">
            {kanbanColunas.map((col) => (
              <div key={col.status} className="flex-shrink-0 w-72 bg-slate-100 rounded-2xl p-3">
                <div className="flex items-center justify-between mb-3">
                  <span className={`text-xs font-semibold px-2.5 py-1 rounded-full border ${statusStyle[col.status]}`}>{col.status}</span>
                  <span className="text-xs text-slate-400 font-medium">{col.itens.length}</span>
                </div>
                <div className="space-y-2">
                  {col.itens.length === 0 && <p className="text-xs text-slate-400 text-center py-6">Nenhuma atividade</p>}
                  {col.itens.map((a) => {
                    const lembrete = a.horario ? calcLembrete(a.horario) : null;
                    const dias = a.status === "Suporte" && a.dataSuporteInicio ? diasEmSuporte(a.dataSuporteInicio) : null;
                    return (
                      <div key={a.id} className="bg-white rounded-xl border border-slate-200 p-3 shadow-sm">
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-semibold text-sm leading-tight">{a.cliente}</p>
                          <div className="flex gap-0.5 shrink-0">
                            <button onClick={() => abrirEdicao(a)} className="p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-md"><Pencil size={13} /></button>
                            <button onClick={() => remover(a.id)}  className="p-1 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-md"><Trash2 size={13} /></button>
                          </div>
                        </div>
                        {a.ka  && <p className="text-xs text-slate-400 mt-0.5">KA: {a.ka}</p>}
                        {a.obs && <p className="text-xs text-slate-500 mt-1.5 line-clamp-2">{a.obs}</p>}
                        <div className="flex flex-wrap gap-1 mt-2">
                          {dias !== null && (
                            <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full border bg-purple-100 text-purple-800 border-purple-200">
                              <Clock size={10} /> {dias === 0 ? "Iniciou hoje" : `${dias} ${dias===1?"dia":"dias"}`}
                            </span>
                          )}
                          {a.valorPedido && a.status === "Fazer pedidos" && (
                            <span className="text-xs font-medium px-2 py-0.5 rounded-full border bg-blue-50 text-blue-700 border-blue-200">
                              💰 {parseFloat(a.valorPedido).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}
                            </span>
                          )}
                          {lembrete && a.status !== "Concluído" && (
                            <span className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full border ${lembrete.cor}`}>
                              <Clock size={10} /> {a.horario} · {lembrete.label}
                            </span>
                          )}
                          {a.prerequisitos?.map((p) => (
                            <span key={p} className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 border border-slate-200">{p}</span>
                          ))}
                        </div>
                        <div className="flex gap-1 mt-2.5 flex-wrap">
                          {STATUS.filter((s) => s !== col.status).map((s) => (
                            <button key={s} onClick={() => mudarStatus(a.id, s)}
                              className="text-xs px-2 py-0.5 rounded-full border bg-slate-50 text-slate-400 border-slate-200 hover:bg-slate-100 transition">
                              → {s}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* ── VIEW LISTA ── */}
        {aba === "lista" && (<>
          <div className="flex flex-col sm:flex-row gap-2 mb-4">
            <div className="relative flex-1 flex flex-col">
              <label className="text-xs font-medium text-slate-500 mb-1">Buscar</label>
              <div className="relative">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar cliente..."
                  className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-slate-300" />
              </div>
            </div>
            <div className="flex flex-col">
              <label className="text-xs font-medium text-slate-500 mb-1">Filtrar por KA</label>
              <select value={filtroKA} onChange={(e) => setFiltroKA(e.target.value)}
                className="px-3 py-2 text-sm rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-slate-300">
                <option>Todos</option>
                {kas.map((k) => <option key={k}>{k}</option>)}
              </select>
            </div>
            <div className="flex flex-col">
              <label className="text-xs font-medium text-slate-500 mb-1">Filtrar por status</label>
              <select value={filtroStatus} onChange={(e) => setFiltroStatus(e.target.value)}
                className="px-3 py-2 text-sm rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-slate-300">
                <option>Todos</option>
                {STATUS.map((s) => <option key={s}>{s}</option>)}
              </select>
            </div>
          </div>

          {filtradas.length === 0 ? (
            <div className="text-center text-slate-400 py-12 bg-white rounded-xl border border-dashed border-slate-200">
              {atividades.length === 0 ? 'Nenhuma atividade ainda. Clique em "Nova atividade" para começar.' : "Nenhuma atividade com esses filtros."}
            </div>
          ) : (
            <div className="space-y-2">
              {filtradas.map((a) => {
                const lembrete = a.horario ? calcLembrete(a.horario) : null;
                return (
                  <div key={a.id} className="bg-white rounded-xl border border-slate-200 p-3 sm:p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold truncate">{a.cliente}</p>
                        <p className="text-xs text-slate-400 mt-0.5">KA: {a.ka || "—"}</p>
                        {a.obs && <p className="text-sm text-slate-500 mt-1.5">{a.obs}</p>}
                        {a.status === "Suporte" && a.dataSuporteInicio && (() => {
                          const ds = diasEmSuporte(a.dataSuporteInicio);
                          return (
                            <div className="inline-flex items-center gap-1 mt-2 text-xs font-medium px-2 py-0.5 rounded-full border bg-purple-100 text-purple-800 border-purple-200">
                              <Clock size={11} /> Em suporte há {ds===0?"menos de 1 dia":`${ds} ${ds===1?"dia":"dias"}`}
                            </div>
                          );
                        })()}
                        {a.status === "Fazer pedidos" && a.valorPedido && (
                          <div className="inline-flex items-center gap-1 mt-2 text-xs font-medium px-2 py-0.5 rounded-full border bg-blue-50 text-blue-700 border-blue-200">
                            💰 {parseFloat(a.valorPedido).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}
                          </div>
                        )}
                        {a.prerequisitos?.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-2">
                            <span className="text-xs text-slate-400 mr-0.5">Falta:</span>
                            {a.prerequisitos.map((p) => (
                              <span key={p} className="text-xs font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">{p}</span>
                            ))}
                          </div>
                        )}
                        {lembrete && a.status !== "Concluído" && (
                          <div className={`inline-flex items-center gap-1 mt-2 text-xs font-medium px-2 py-0.5 rounded-full border ${lembrete.cor}`}>
                            <Clock size={11} /> {a.horario} — {lembrete.label} ({formatDiff(lembrete.diff)})
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button onClick={() => abrirEdicao(a)} className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg"><Pencil size={15} /></button>
                        <button onClick={() => remover(a.id)}  className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg"><Trash2 size={15} /></button>
                      </div>
                    </div>
                    <div className="flex gap-2 mt-2.5">
                      {STATUS.map((s) => (
                        <button key={s} onClick={() => mudarStatus(a.id, s)}
                          className={`text-xs font-medium px-2.5 py-1 rounded-full border transition ${a.status===s ? statusStyle[s] : "bg-slate-50 text-slate-400 border-slate-200 hover:bg-slate-100"}`}>
                          {a.status===s && "● "}{s}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {atividades.length > 0 && (
            <button onClick={limparTudo} className="mt-6 flex items-center gap-1.5 text-xs text-slate-400 hover:text-red-500">
              <RotateCcw size={13} /> Limpar tudo
            </button>
          )}
        </>)}
      </div>

      {/* ── Modal: Nova / Editar atividade ── */}
      {mostrarForm && (
        <div className="fixed inset-0 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4 z-50">
          <div className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl p-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-bold text-lg">{editando ? "Editar atividade" : "Nova atividade"}</h2>
              <button onClick={() => setMostrarForm(false)} className="text-slate-400 hover:text-slate-700"><X size={20} /></button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="text-xs font-medium text-slate-500">Cliente</label>
                {!editando && clientesConhecidos.length > 0 && (
                  <div className="flex gap-1 mt-1 mb-1.5">
                    <button onClick={() => { setModoCliente("existente"); setForm({...form,cliente:""}); }}
                      className={`flex-1 text-xs py-1 rounded-lg border transition font-medium ${modoCliente==="existente"?"bg-slate-800 text-white border-slate-800":"bg-slate-50 text-slate-500 border-slate-200"}`}>
                      Cliente existente
                    </button>
                    <button onClick={() => { setModoCliente("novo"); setForm({...form,cliente:""}); }}
                      className={`flex-1 text-xs py-1 rounded-lg border transition font-medium ${modoCliente==="novo"?"bg-slate-800 text-white border-slate-800":"bg-slate-50 text-slate-500 border-slate-200"}`}>
                      Novo cliente
                    </button>
                  </div>
                )}
                {modoCliente==="existente" && !editando && clientesConhecidos.length > 0 ? (
                  <select value={form.cliente} onChange={(e) => setForm({...form,cliente:e.target.value})}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-300 bg-white">
                    <option value="">Selecione um cliente...</option>
                    {clientesConhecidos.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                ) : (
                  <input value={form.cliente} onChange={(e) => setForm({...form,cliente:e.target.value})} autoFocus
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-300"
                    placeholder="Ex: Mercadinho São José" />
                )}
              </div>
              <div>
                <label className="text-xs font-medium text-slate-500">Key account responsável</label>
                <input list="lista-kas" value={form.ka} onChange={(e) => setForm({...form,ka:e.target.value})}
                  className="w-full mt-1 px-3 py-2 text-sm rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-300"
                  placeholder="Escolha ou digite um novo" />
                <datalist id="lista-kas">{kas.map((k) => <option key={k} value={k} />)}</datalist>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-500">Status</label>
                <div className="flex gap-2 mt-1">
                  {STATUS.map((s) => (
                    <button key={s} onClick={() => setForm({...form,status:s})}
                      className={`flex-1 text-sm font-medium px-2 py-2 rounded-lg border transition ${form.status===s ? statusStyle[s] : "bg-slate-50 text-slate-500 border-slate-200"}`}>
                      {s}
                    </button>
                  ))}
                </div>
              </div>
              {form.status === "Fazer pedidos" && (
                <div>
                  <label className="text-xs font-medium text-slate-500">Valor aproximado do pedido (opcional)</label>
                  <div className="relative mt-1">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm">R$</span>
                    <input type="number" min="0" step="0.01" value={form.valorPedido} onChange={(e) => setForm({...form,valorPedido:e.target.value})}
                      className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-300" placeholder="0,00" />
                  </div>
                </div>
              )}
              {form.status === "Suporte" && (
                <div>
                  <label className="text-xs font-medium text-slate-500">Data de início do suporte</label>
                  <input type="date" value={form.dataSuporteInicio} onChange={(e) => setForm({...form,dataSuporteInicio:e.target.value})}
                    className="w-full mt-1 px-3 py-2 text-sm rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-300" />
                </div>
              )}
              <div>
                <label className="text-xs font-medium text-slate-500">O que falta para finalizar? (opcional)</label>
                <div className="flex flex-wrap gap-2 mt-1.5">
                  {prereqs.map((p) => {
                    const ativo = form.prerequisitos.includes(p);
                    return (
                      <button key={p} type="button"
                        onClick={() => setForm((f) => ({...f, prerequisitos: ativo ? f.prerequisitos.filter((x)=>x!==p) : [...f.prerequisitos,p]}))}
                        className={`text-xs font-medium px-3 py-1.5 rounded-full border transition ${ativo?"bg-slate-800 text-white border-slate-800":"bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100"}`}>
                        {ativo?"✓ ":""}{p}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-500">Horário do lembrete (opcional)</label>
                <div className="relative mt-1">
                  <Clock size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input type="time" value={form.horario} onChange={(e) => setForm({...form,horario:e.target.value})}
                    className="w-full pl-8 pr-3 py-2 text-sm rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-300" />
                </div>
                <p className="text-xs text-slate-400 mt-1">🔵 No prazo (+15min) · 🟠 No limite (menos de 15min) · 🔴 Em atraso</p>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-500">Observação (opcional)</label>
                <textarea value={form.obs} onChange={(e) => setForm({...form,obs:e.target.value})} rows={2}
                  className="w-full mt-1 px-3 py-2 text-sm rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-300 resize-none"
                  placeholder="Ex: aguardando retorno sobre freight mínimo" />
              </div>
            </div>
            <div className="flex gap-2 mt-5">
              <button onClick={() => setMostrarForm(false)} className="flex-1 py-2 text-sm font-medium text-slate-600 border border-slate-200 rounded-lg hover:bg-slate-50">Cancelar</button>
              <button onClick={salvarAtividade} disabled={!form.cliente.trim()}
                className="flex-1 flex items-center justify-center gap-1.5 py-2 text-sm font-medium text-white bg-slate-800 rounded-lg hover:bg-slate-900 disabled:opacity-40">
                <Check size={16} /> Salvar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal: Configurações ── */}
      {mostrarConfig && (
        <div className="fixed inset-0 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4 z-50">
          <div className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl p-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-5">
              <div className="flex items-center gap-2">
                <Settings size={18} className="text-slate-500" />
                <h2 className="font-bold text-lg">Configurações</h2>
              </div>
              <button onClick={() => { setMostrarConfig(false); setEditandoKAIdx(null); }} className="text-slate-400 hover:text-slate-700"><X size={20} /></button>
            </div>
            <div className="mb-6">
              <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-3">Key Accounts</h3>
              <div className="space-y-2">
                {kas.map((ka, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    {editandoKAIdx === idx ? (
                      <>
                        <input autoFocus value={editandoKAValor} onChange={(e) => setEditandoKAValor(e.target.value)}
                          onKeyDown={(e) => { if(e.key==="Enter") renomearKA(); if(e.key==="Escape") setEditandoKAIdx(null); }}
                          className="flex-1 px-3 py-1.5 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-slate-300" />
                        <button onClick={renomearKA}                  className="p-1.5 text-green-600 hover:bg-green-50 rounded-lg"><Check size={15} /></button>
                        <button onClick={() => setEditandoKAIdx(null)} className="p-1.5 text-slate-400 hover:bg-slate-100 rounded-lg"><X size={15} /></button>
                      </>
                    ) : (
                      <>
                        <span className="flex-1 text-sm px-3 py-1.5 bg-slate-50 rounded-lg border border-slate-200">{ka}</span>
                        <button onClick={() => { setEditandoKAIdx(idx); setEditandoKAValor(ka); }} className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg"><Pencil size={15} /></button>
                        <button onClick={() => excluirKA(idx)} className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg"><Trash2 size={15} /></button>
                      </>
                    )}
                  </div>
                ))}
              </div>
              <div className="flex gap-2 mt-3">
                <input value={novoKA} onChange={(e) => setNovoKA(e.target.value)}
                  onKeyDown={(e) => { if(e.key==="Enter") adicionarKA(); }}
                  placeholder="Novo KA..."
                  className="flex-1 px-3 py-1.5 text-sm rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-300" />
                <button onClick={adicionarKA} disabled={!novoKA.trim() || kas.includes(novoKA.trim())}
                  className="flex items-center gap-1 px-3 py-1.5 text-sm font-medium bg-slate-800 text-white rounded-lg hover:bg-slate-900 disabled:opacity-40">
                  <Plus size={14} /> Adicionar
                </button>
              </div>
            </div>
            <div>
              <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-3">Pré-requisitos</h3>
              <div className="flex flex-wrap gap-2 mb-3">
                {prereqs.map((p) => (
                  <div key={p} className="flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-full border bg-slate-50 text-slate-600 border-slate-200">
                    {p}
                    <button onClick={() => excluirPrereq(p)} className="text-slate-300 hover:text-red-500 ml-0.5 text-base leading-none">×</button>
                  </div>
                ))}
              </div>
              <div className="flex gap-2">
                <input value={novoPrereq} onChange={(e) => setNovoPrereq(e.target.value)}
                  onKeyDown={(e) => { if(e.key==="Enter") adicionarPrereq(); }}
                  placeholder="Novo pré-requisito..."
                  className="flex-1 px-3 py-1.5 text-sm rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-300" />
                <button onClick={adicionarPrereq} disabled={!novoPrereq.trim() || prereqs.includes(novoPrereq.trim())}
                  className="flex items-center gap-1 px-3 py-1.5 text-sm font-medium bg-slate-800 text-white rounded-lg hover:bg-slate-900 disabled:opacity-40">
                  <Plus size={14} /> Adicionar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}