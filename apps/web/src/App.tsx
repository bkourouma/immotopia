import React, { lazy, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, Outlet, useParams, useSearchParams } from 'react-router-dom';
import { App as AntApp, ConfigProvider } from 'antd';
import { buildAntdTheme } from './theme/antd-theme';
import './i18n';
import { LanguageProvider } from './i18n/LanguageProvider';
import { LanguagePreferenceSync } from './i18n/LanguagePreferenceSync';
import { useLanguage } from './i18n/useLanguage';
import { FeedbackBridge } from './lib/feedback';
import { QueryClientProvider } from '@tanstack/react-query';
import { createQueryClient } from './lib/query-client';
// Atelier de verification visuelle. La garde est sur L IMPORT, pas seulement
// sur la route : Vite remplace `import.meta.env.DEV` par `false` au build, le
// ternaire se reduit a `null`, et Rollup elimine alors l import dynamique avec
// tout le module. Garder l import au niveau du module et ne conditionner que la
// route produisait bien un chunk `Atelier-*.js` dans le build de production —
// verifie, puis corrige.
const Atelier = import.meta.env.DEV ? lazy(() => import('./dev/atelier/Atelier')) : null;
// `NotFound` est `lazy` pour la meme raison qu'`AccessDenied` : il tire
// `Result` d'Ant Design pour un ecran que l'on n'atteint qu'en se trompant
// d'adresse.
const NotFound = lazy(() => import('./components/primitives/NotFound').then(m => ({ default: m.NotFound })));
// La coquille est `lazy` au meme titre que les ecrans : elle n'est utile
// qu'apres authentification, et l'importer statiquement faisait payer a
// /login tout le Menu, le Layout et le Drawer d'Ant Design — mesure : +102 Ko
// gzip sur le chunk d'entree.
const AppShell = lazy(() =>
  import(/* webpackChunkName: "shell" */ './components/shell/AppShell').then(m => ({ default: m.AppShell }))
);
import { useBreakpoint } from './hooks/useBreakpoint';
import { AuthProvider } from './context/AuthContext';
import { ProtectedRoute } from './components/ProtectedRoute';
import { SupportAccessBanner } from './components/SupportAccessBanner';
import { ErrorBoundary } from './components/ErrorBoundary';
import { TenantRedirect } from './components/TenantRedirect';
import { t } from './i18n/t';
const Register = lazy(() =>
  import(/* webpackChunkName: "pages-root" */ './pages/Register').then(m => ({ default: m.Register }))
);
const VerifyEmail = lazy(() =>
  import(/* webpackChunkName: "pages-root" */ './pages/VerifyEmail').then(m => ({ default: m.VerifyEmail }))
);
const Login = lazy(() =>
  import(/* webpackChunkName: "pages-root" */ './pages/Login').then(m => ({ default: m.Login }))
);
// Rapport mensuel propriétaire : page publique (lien sécurisé, jeton dans le fragment),
// hors AppShell et hors ProtectedRoute.
const OwnerMonthlyReportPage = lazy(() =>
  import(/* webpackChunkName: "public-report" */ './pages/public/OwnerMonthlyReportPage').then(m => ({
    default: m.OwnerMonthlyReportPage
  }))
);
// Paiement d'un loyer par lien sécurisé (spec 039) : pages publiques, sans session,
// hors AppShell et hors ProtectedRoute ; chunks lazy, rien dans le budget d'entrée.
// AG en direct (spec 043) : page publique à lien personnel (jeton dans le fragment), sans session.
const MeetingLivePage = lazy(() =>
  import(/* webpackChunkName: "public-meeting-live" */ './pages/public/MeetingLivePage').then(m => ({
    default: m.MeetingLivePage
  }))
);
// Projection de salle d'une AG : plein écran, gestionnaire connecté, hors AppShell.
const SyndicMeetingProjection = lazy(() =>
  import(/* webpackChunkName: "syndics" */ './pages/syndics/SyndicMeetingProjection').then(m => ({
    default: m.SyndicMeetingProjection
  }))
);
const InstallmentPaymentPage = lazy(() =>
  import(/* webpackChunkName: "public-payment" */ './pages/public/InstallmentPaymentPage').then(m => ({
    default: m.InstallmentPaymentPage
  }))
);
const InstallmentPaymentStatusPage = lazy(() =>
  import(/* webpackChunkName: "public-payment" */ './pages/public/InstallmentPaymentStatusPage').then(m => ({
    default: m.InstallmentPaymentStatusPage
  }))
);
// Paiement des charges de copropriété par lien sécurisé (spec 042) : mêmes règles que ci-dessus.
// Pages écrites par un autre agent, export par défaut.
const ChargeCallPaymentPage = lazy(
  () => import(/* webpackChunkName: "public-payment" */ './pages/public/ChargeCallPaymentPage')
);
const ChargeCallPaymentStatusPage = lazy(
  () => import(/* webpackChunkName: "public-payment" */ './pages/public/ChargeCallPaymentStatusPage')
);
// Signature électronique (spec 044) : page publique à jeton dans le chemin, hors AppShell.
const SignaturePage = lazy(() =>
  import(/* webpackChunkName: "public-signature" */ './pages/public/SignaturePage').then(m => ({
    default: m.SignaturePage
  }))
);
const Dashboard = lazy(() =>
  import(/* webpackChunkName: "pages-root" */ './pages/Dashboard').then(m => ({ default: m.Dashboard }))
);
const Properties = lazy(() =>
  import(/* webpackChunkName: "properties" */ './pages/properties/Properties').then(m => ({ default: m.Properties }))
);
const PropertyCreate = lazy(() =>
  import(/* webpackChunkName: "properties" */ './pages/properties/PropertyCreate').then(m => ({
    default: m.PropertyCreate
  }))
);
const PropertyEdit = lazy(() =>
  import(/* webpackChunkName: "properties" */ './pages/properties/PropertyEdit').then(m => ({
    default: m.PropertyEdit
  }))
);
const PropertyDetail = lazy(() =>
  import(/* webpackChunkName: "properties" */ './pages/properties/PropertyDetail').then(m => ({
    default: m.PropertyDetail
  }))
);
const PropertyVisitsCalendar = lazy(() =>
  import(/* webpackChunkName: "properties" */ './pages/properties/PropertyVisitsCalendar').then(m => ({
    default: m.PropertyVisitsCalendar
  }))
);
const PatrimoineHome = lazy(() =>
  import(/* webpackChunkName: "patrimoine" */ './pages/patrimoine/PatrimoineOverviewPage').then(m => ({
    default: m.PatrimoineHome
  }))
);
const PatrimoinePerformancePage = lazy(() =>
  import(/* webpackChunkName: "patrimoine" */ './pages/patrimoine/PatrimoinePerformancePage').then(m => ({
    default: m.PatrimoinePerformancePage
  }))
);
const WorkProgramsPage = lazy(() =>
  import(/* webpackChunkName: "patrimoine" */ './pages/patrimoine/work-programs/WorkProgramsPage').then(m => ({
    default: m.WorkProgramsPage
  }))
);
const CashPlanPage = lazy(() =>
  import(/* webpackChunkName: "patrimoine" */ './pages/patrimoine/CashPlanPage').then(m => ({
    default: m.CashPlanPage
  }))
);
// Spec 038 — import en masse du patrimoine (biens, valorisations).
const ImportPatrimoinePage = lazy(() =>
  import(/* webpackChunkName: "patrimoine" */ './pages/patrimoine/import/ImportPatrimoinePage').then(m => ({
    default: m.ImportPatrimoinePage
  }))
);
const InsuranceClaimsPage = lazy(
  () => import(/* webpackChunkName: "patrimoine" */ './pages/insurance/InsuranceClaimsPage')
);
const OwnerStatementsPage = lazy(() =>
  import(/* webpackChunkName: "patrimoine" */ './pages/patrimoine/statements/OwnerStatementsPage').then(m => ({
    default: m.OwnerStatementsPage
  }))
);
const OwnerStatementDetailPage = lazy(() =>
  import(/* webpackChunkName: "patrimoine" */ './pages/patrimoine/statements/OwnerStatementDetailPage').then(m => ({
    default: m.OwnerStatementDetailPage
  }))
);
// Lot P4 — entités détentrices (SCI/holding) et fiscalité CI/ML.
const HoldingEntitiesPage = lazy(() =>
  import(/* webpackChunkName: "patrimoine" */ './pages/patrimoine/entities/HoldingEntitiesPage').then(m => ({
    default: m.HoldingEntitiesPage
  }))
);
const HoldingEntityDetailPage = lazy(() =>
  import(/* webpackChunkName: "patrimoine" */ './pages/patrimoine/entities/HoldingEntityDetailPage').then(m => ({
    default: m.HoldingEntityDetailPage
  }))
);
const TaxParametersPage = lazy(() =>
  import(/* webpackChunkName: "patrimoine" */ './pages/patrimoine/tax/TaxParametersPage').then(m => ({
    default: m.TaxParametersPage
  }))
);
// Lot B3 — accès en lecture seule des tiers de confiance (notaire, expert-comptable, banquier).
const ExternalAccessPage = lazy(() =>
  import(/* webpackChunkName: "patrimoine" */ './pages/patrimoine/external-access/ExternalAccessPage').then(m => ({
    default: m.ExternalAccessPage
  }))
);
const ExternalAccessViewPage = lazy(() =>
  import(/* webpackChunkName: "public-external-access" */ './pages/public/ExternalAccessViewPage').then(m => ({
    default: m.ExternalAccessViewPage
  }))
);
// Lot B2 — régularisation foncière (spec 033).
const LandRegularizationListPage = lazy(() =>
  import(/* webpackChunkName: "patrimoine" */ './pages/patrimoine/land/LandRegularizationListPage').then(m => ({
    default: m.LandRegularizationListPage
  }))
);
const LandRegularizationDetailPage = lazy(() =>
  import(/* webpackChunkName: "patrimoine" */ './pages/patrimoine/land/LandRegularizationDetailPage').then(m => ({
    default: m.LandRegularizationDetailPage
  }))
);
// Module financier — regroupe dans un seul morceau : les quatre ecrans se
// consultent a la suite (une balance, puis le releve qu'elle ouvre), et les
// separer ferait payer un aller-retour reseau a chaque clic.
const BalanceClients = lazy(() =>
  import(/* webpackChunkName: "finance" */ './pages/finance/BalanceClients').then(m => ({
    default: m.BalanceClients
  }))
);
const BalanceAgee = lazy(() =>
  import(/* webpackChunkName: "finance" */ './pages/finance/BalanceAgee').then(m => ({ default: m.BalanceAgee }))
);
// Espace « Reversements et commissions » : même relais que le stock, voir
// `pages/finance/reversement-pages.ts` (budget §8.1 du chunk d'entrée).
const reversementPages = () => import(/* webpackChunkName: "finance" */ './pages/finance/reversement-pages');
const CommissionsAgents = lazy(() => reversementPages().then(m => m.loadCommissionsAgents()));
const ComptesProprietaires = lazy(() => reversementPages().then(m => m.loadComptesProprietaires()));
const CompteProprietaire = lazy(() => reversementPages().then(m => m.loadCompteProprietaire()));
const Releve = lazy(() =>
  import(/* webpackChunkName: "finance" */ './pages/finance/Releve').then(m => ({ default: m.Releve }))
);
const SalesDashboard = lazy(() =>
  import(/* webpackChunkName: "sales" */ './pages/sales/SalesDashboard').then(m => ({ default: m.SalesDashboard }))
);
const SaleMandates = lazy(() =>
  import(/* webpackChunkName: "sales" */ './pages/sales/SaleMandates').then(m => ({ default: m.SaleMandates }))
);
const SaleMandateDetail = lazy(() =>
  import(/* webpackChunkName: "sales" */ './pages/sales/SaleMandateDetail').then(m => ({
    default: m.SaleMandateDetail
  }))
);
const SaleAgreementDetail = lazy(() =>
  import(/* webpackChunkName: "sales" */ './pages/sales/SaleAgreementDetail').then(m => ({
    default: m.SaleAgreementDetail
  }))
);
const SaleCommissions = lazy(() =>
  import(/* webpackChunkName: "sales" */ './pages/sales/SaleCommissions').then(m => ({ default: m.SaleCommissions }))
);
const Comptabilite = lazy(() =>
  import(/* webpackChunkName: "finance" */ './pages/finance/Comptabilite').then(m => ({ default: m.Comptabilite }))
);
// Comptabilité de l'agence : une sous-page par lecture (lot C), chargées à la demande.
const ComptabiliteJournal = lazy(() =>
  import(/* webpackChunkName: "finance" */ './pages/finance/comptabilite/JournalPage').then(m => ({
    default: m.JournalPage
  }))
);
const ComptabiliteGrandLivre = lazy(() =>
  import(/* webpackChunkName: "finance" */ './pages/finance/comptabilite/GrandLivrePage').then(m => ({
    default: m.GrandLivrePage
  }))
);
const ComptabiliteBalance = lazy(() =>
  import(/* webpackChunkName: "finance" */ './pages/finance/comptabilite/BalancePage').then(m => ({
    default: m.BalancePage
  }))
);
const ComptabiliteMandants = lazy(() =>
  import(/* webpackChunkName: "finance" */ './pages/finance/comptabilite/MandantsPage').then(m => ({
    default: m.MandantsPage
  }))
);
const Caisse = lazy(() =>
  import(/* webpackChunkName: "finance" */ './pages/finance/Caisse').then(m => ({ default: m.Caisse }))
);
const Tresorerie = lazy(() =>
  import(/* webpackChunkName: "finance" */ './pages/finance/Tresorerie').then(m => ({ default: m.Tresorerie }))
);
const Facturation = lazy(() =>
  import(/* webpackChunkName: "finance" */ './pages/finance/Facturation').then(m => ({ default: m.Facturation }))
);
// Module financier, lot 2 — meme morceau que le lot 1 : les ecrans se
// consultent a la suite (une balance fournisseurs, puis la facture qu'elle
// ouvre), et les separer ferait payer un aller-retour reseau a chaque clic.
// Espace « Fournisseurs et commandes » : même relais que le stock, voir
// `pages/finance/fournisseur-pages.ts` (budget §8.1 du chunk d'entrée).
const fournisseurPages = () => import(/* webpackChunkName: "finance" */ './pages/finance/fournisseur-pages');
const Fournisseurs = lazy(() => fournisseurPages().then(m => m.loadFournisseurs()));
const BalanceFournisseurs = lazy(() => fournisseurPages().then(m => m.loadBalanceFournisseurs()));
const FactureFournisseur = lazy(() => fournisseurPages().then(m => m.loadFactureFournisseur()));
// Espace « Suivi des chantiers » : même relais que le stock, voir
// `pages/finance/chantier-pages.ts` (budget §8.1 du chunk d'entrée).
const chantierPages = () => import(/* webpackChunkName: "finance" */ './pages/finance/chantier-pages');
const Chantiers = lazy(() => chantierPages().then(m => m.loadChantiers()));
const AvancementChantiers = lazy(() => chantierPages().then(m => m.loadAvancementChantiers()));
const ChantierDetail = lazy(() => chantierPages().then(m => m.loadChantierDetail()));
const PieceDeCaisse = lazy(() =>
  import(/* webpackChunkName: "finance" */ './pages/finance/PieceDeCaisse').then(m => ({ default: m.PieceDeCaisse }))
);
const BudgetChantier = lazy(() => chantierPages().then(m => m.loadBudgetChantier()));
const BonsDeCommande = lazy(() => fournisseurPages().then(m => m.loadBonsDeCommande()));
const BonDeCommande = lazy(() => fournisseurPages().then(m => m.loadBonDeCommande()));
const BauxDeTerrain = lazy(() => chantierPages().then(m => m.loadBauxDeTerrain()));
const BailDeTerrain = lazy(() => chantierPages().then(m => m.loadBailDeTerrain()));
const Associations = lazy(() => reversementPages().then(m => m.loadAssociations()));
const Association = lazy(() => reversementPages().then(m => m.loadAssociation()));
const Salaires = lazy(() =>
  import(/* webpackChunkName: "finance" */ './pages/finance/Salaires').then(m => ({
    default: m.Salaires
  }))
);
const Salarie = lazy(() =>
  import(/* webpackChunkName: "finance" */ './pages/finance/Salarie').then(m => ({
    default: m.Salarie
  }))
);
const Tacherons = lazy(() =>
  import(/* webpackChunkName: "finance" */ './pages/finance/Tacherons').then(m => ({
    default: m.Tacherons
  }))
);
const Tacheron = lazy(() =>
  import(/* webpackChunkName: "finance" */ './pages/finance/Tacheron').then(m => ({
    default: m.Tacheron
  }))
);
// Espace « Gestion du stock » : un seul import() ici, vers le relais
// `stock-pages`, qui porte ceux des écrans et leurs listes de préchargement hors
// du chunk d'entrée (budget §8.1). Un nouvel écran du stock s'ajoute dans ce
// relais, pas ici.
const stockPages = () => import(/* webpackChunkName: "finance" */ './pages/finance/stock-pages');
const Stock = lazy(() => stockPages().then(m => m.loadStock()));
const StockReferentiel = lazy(() => stockPages().then(m => m.loadStockReferentiel()));
const StockInventaire = lazy(() => stockPages().then(m => m.loadStockInventaire()));
const StockChantier = lazy(() => stockPages().then(m => m.loadStockChantier()));
const StockMagasin = lazy(() => stockPages().then(m => m.loadStockMagasin()));
const StockPreneurs = lazy(() => stockPages().then(m => m.loadStockPreneurs()));
const StockControle = lazy(() => stockPages().then(m => m.loadStockControle()));
// Lot 041 — inventaire de chantier par WhatsApp, par le même relais.
const StockWhatsapp = lazy(() => stockPages().then(m => m.loadStockWhatsapp()));
const StockComptagesTerrain = lazy(() => stockPages().then(m => m.loadStockComptagesTerrain()));
const RetenuesDeGarantie = lazy(() =>
  import(/* webpackChunkName: "finance" */ './pages/finance/RetenuesDeGarantie').then(m => ({
    default: m.RetenuesDeGarantie
  }))
);
const ClotureChantier = lazy(() => chantierPages().then(m => m.loadClotureChantier()));
const TableauDeBordChantiers = lazy(() => chantierPages().then(m => m.loadTableauDeBordChantiers()));
const FileDeValidation = lazy(() =>
  import(/* webpackChunkName: "finance" */ './pages/finance/FileDeValidation').then(m => ({
    default: m.FileDeValidation
  }))
);
const Importation = lazy(() =>
  import(/* webpackChunkName: "finance" */ './pages/finance/Importation').then(m => ({
    default: m.Importation
  }))
);
const SyndicsList = lazy(() =>
  import(/* webpackChunkName: "syndics" */ './pages/syndics/SyndicsList').then(m => ({ default: m.SyndicsList }))
);
const SyndicDetail = lazy(() =>
  import(/* webpackChunkName: "syndics" */ './pages/syndics/SyndicDetail').then(m => ({ default: m.SyndicDetail }))
);
const SyndicLots = lazy(() =>
  import(/* webpackChunkName: "syndics" */ './pages/syndics/SyndicLots').then(m => ({ default: m.SyndicLots }))
);
const SyndicCharges = lazy(() =>
  import(/* webpackChunkName: "syndics" */ './pages/syndics/SyndicCharges').then(m => ({ default: m.SyndicCharges }))
);
const SyndicMeetings = lazy(() =>
  import(/* webpackChunkName: "syndics" */ './pages/syndics/SyndicMeetings').then(m => ({ default: m.SyndicMeetings }))
);
const SyndicMeetingDetail = lazy(() =>
  import(/* webpackChunkName: "syndics" */ './pages/syndics/SyndicMeetingDetail').then(m => ({
    default: m.SyndicMeetingDetail
  }))
);
const SyndicProviders = lazy(() =>
  import(/* webpackChunkName: "syndics" */ './pages/syndics/SyndicProviders').then(m => ({
    default: m.SyndicProviders
  }))
);
const SyndicDocuments = lazy(() =>
  import(/* webpackChunkName: "syndics" */ './pages/syndics/SyndicDocuments').then(m => ({
    default: m.SyndicDocuments
  }))
);
const SyndicFinances = lazy(() =>
  import(/* webpackChunkName: "syndics" */ './pages/syndics/SyndicFinances').then(m => ({ default: m.SyndicFinances }))
);
const SyndicRecovery = lazy(() =>
  import(/* webpackChunkName: "syndics" */ './pages/syndics/SyndicRecovery').then(m => ({ default: m.SyndicRecovery }))
);
const SyndicMonthlyTracking = lazy(() =>
  import(/* webpackChunkName: "syndics" */ './pages/syndics/SyndicMonthlyTracking').then(m => ({
    default: m.SyndicMonthlyTracking
  }))
);
const SyndicReceipts = lazy(() =>
  import(/* webpackChunkName: "syndics" */ './pages/syndics/SyndicReceipts').then(m => ({
    default: m.SyndicReceipts
  }))
);
const SyndicOwnerAccount = lazy(() =>
  import(/* webpackChunkName: "syndics" */ './pages/syndics/SyndicOwnerAccount').then(m => ({
    default: m.SyndicOwnerAccount
  }))
);
const SyndicAccounting = lazy(() =>
  import(/* webpackChunkName: "syndics" */ './pages/syndics/SyndicAccounting').then(m => ({
    default: m.SyndicAccounting
  }))
);
const SyndicBudgets = lazy(() =>
  import(/* webpackChunkName: "syndics" */ './pages/syndics/SyndicBudgets').then(m => ({ default: m.SyndicBudgets }))
);
const SyndicChargeSchedules = lazy(() =>
  import(/* webpackChunkName: "syndics" */ './pages/syndics/SyndicChargeSchedules').then(m => ({
    default: m.SyndicChargeSchedules
  }))
);
const SyndicProfilesIncidents = lazy(() =>
  import(/* webpackChunkName: "syndics" */ './pages/syndics/SyndicProfilesIncidents').then(m => ({
    default: m.SyndicProfilesIncidents
  }))
);
const SyndicOnlinePayments = lazy(() =>
  import(/* webpackChunkName: "syndics" */ './pages/syndics/SyndicOnlinePayments').then(m => ({
    default: m.SyndicOnlinePayments
  }))
);
const SyndicDirectDebit = lazy(() =>
  import(/* webpackChunkName: "syndics" */ './pages/syndics/SyndicDirectDebit').then(m => ({
    default: m.SyndicDirectDebit
  }))
);
const SyndicDirectDebitRemittanceDetail = lazy(() =>
  import(/* webpackChunkName: "syndics" */ './pages/syndics/SyndicDirectDebitRemittanceDetail').then(m => ({
    default: m.SyndicDirectDebitRemittanceDetail
  }))
);
const SyndicMandatingAgencies = lazy(() =>
  import(/* webpackChunkName: "syndics" */ './pages/syndics/SyndicMandatingAgencies').then(m => ({
    default: m.SyndicMandatingAgencies
  }))
);
// Layout d'onglets commun aux trois familles d'écrans Syndic (Copropriété,
// Finances, Assemblées et documents) — même découpe de chunk que les écrans
// qu'il encadre : il ne sert jamais seul.
const SyndicWorkspaceLayout = lazy(() =>
  import(/* webpackChunkName: "syndics" */ './components/navigation/SyndicWorkspaceLayout').then(m => ({
    default: m.SyndicWorkspaceLayout
  }))
);
// Même principe pour les espaces à onglets de la finance (Caisse et
// trésorerie, Facturation et balances, Suivi des chantiers…).
const FinanceWorkspaceLayout = lazy(() =>
  import(/* webpackChunkName: "finance" */ './components/navigation/FinanceWorkspaceLayout').then(m => ({
    default: m.FinanceWorkspaceLayout
  }))
);
const ForgotPassword = lazy(() =>
  import(/* webpackChunkName: "pages-root" */ './pages/ForgotPassword').then(m => ({ default: m.ForgotPassword }))
);
const ResetPassword = lazy(() =>
  import(/* webpackChunkName: "pages-root" */ './pages/ResetPassword').then(m => ({ default: m.ResetPassword }))
);
const AuthCallback = lazy(() =>
  import(/* webpackChunkName: "pages-root" */ './pages/AuthCallback').then(m => ({ default: m.AuthCallback }))
);
const AcceptInvitePage = lazy(() =>
  import(/* webpackChunkName: "auth" */ './pages/auth/AcceptInvitePage').then(m => ({ default: m.AcceptInvitePage }))
);
const SettingsLayout = lazy(() =>
  import(/* webpackChunkName: "settings" */ './pages/settings/SettingsLayout').then(m => ({
    default: m.SettingsLayout
  }))
);
const ProfilePage = lazy(() =>
  import(/* webpackChunkName: "settings" */ './pages/settings/ProfilePage').then(m => ({ default: m.ProfilePage }))
);
// Admin pages
const TenantsList = lazy(() =>
  import(/* webpackChunkName: "admin" */ './pages/admin/TenantsList').then(m => ({ default: m.TenantsList }))
);
const TenantDetail = lazy(() =>
  import(/* webpackChunkName: "admin" */ './pages/admin/TenantDetail').then(m => ({ default: m.TenantDetail }))
);
const TenantCreate = lazy(() =>
  import(/* webpackChunkName: "admin" */ './pages/admin/TenantCreate').then(m => ({ default: m.TenantCreate }))
);
const TenantEdit = lazy(() =>
  import(/* webpackChunkName: "admin" */ './pages/admin/TenantEdit').then(m => ({ default: m.TenantEdit }))
);
const Statistics = lazy(() =>
  import(/* webpackChunkName: "admin" */ './pages/admin/Statistics').then(m => ({ default: m.Statistics }))
);
const assistantPages = () => import('./pages/assistant/assistant-pages');
const AiSettingsPage = lazy(() => assistantPages().then(module => module.loadAiSettings()));
const AuditLogs = lazy(() =>
  import(/* webpackChunkName: "admin" */ './pages/admin/AuditLogs').then(m => ({ default: m.AuditLogs }))
);
const AdminCollaboratorDetail = lazy(() =>
  import(/* webpackChunkName: "admin" */ './pages/admin/AdminCollaboratorDetail').then(m => ({
    default: m.AdminCollaboratorDetail
  }))
);
const AdminInviteCollaborator = lazy(() =>
  import(/* webpackChunkName: "admin" */ './pages/admin/AdminInviteCollaborator').then(m => ({
    default: m.AdminInviteCollaborator
  }))
);
const RolesPermissions = lazy(() =>
  import(/* webpackChunkName: "admin" */ './pages/admin/RolesPermissions').then(m => ({ default: m.RolesPermissions }))
);
// Tenant pages
const CollaboratorsList = lazy(() =>
  import(/* webpackChunkName: "tenant" */ './pages/tenant/CollaboratorsList').then(m => ({
    default: m.CollaboratorsList
  }))
);
const CollaboratorDetail = lazy(() =>
  import(/* webpackChunkName: "tenant" */ './pages/tenant/CollaboratorDetail').then(m => ({
    default: m.CollaboratorDetail
  }))
);
const InviteCollaborator = lazy(() =>
  import(/* webpackChunkName: "tenant" */ './pages/tenant/InviteCollaborator').then(m => ({
    default: m.InviteCollaborator
  }))
);
const InvitationsList = lazy(() =>
  import(/* webpackChunkName: "tenant" */ './pages/tenant/InvitationsList').then(m => ({ default: m.InvitationsList }))
);
const TenantRolesList = lazy(() =>
  import(/* webpackChunkName: "tenant" */ './pages/tenant/TenantRolesList').then(m => ({ default: m.TenantRolesList }))
);
const TenantRoleEditor = lazy(() =>
  import(/* webpackChunkName: "tenant" */ './pages/tenant/TenantRoleEditor').then(m => ({
    default: m.TenantRoleEditor
  }))
);
const TenantSettings = lazy(() =>
  import(/* webpackChunkName: "tenant" */ './pages/tenant/TenantSettings').then(m => ({ default: m.TenantSettings }))
);
const TenantActivityLog = lazy(() =>
  import(/* webpackChunkName: "tenant" */ './pages/tenant/TenantActivityLog').then(m => ({
    default: m.TenantActivityLog
  }))
);
const AgencyFinanceSettings = lazy(() =>
  import(/* webpackChunkName: "tenant" */ './pages/tenant/AgencyFinanceSettings').then(m => ({
    default: m.AgencyFinanceSettings
  }))
);
// Abonnements par packs (vague 2, lot C) : consultation seule pour l'agence.
const TenantSubscriptionSettings = lazy(() =>
  import(/* webpackChunkName: "tenant" */ './pages/tenant/TenantSubscriptionSettings').then(m => ({
    default: m.TenantSubscriptionSettings
  }))
);
const LeaseEndingSettingsPage = lazy(
  () => import(/* webpackChunkName: "settings" */ './pages/settings/LeaseEndingSettingsPage')
);
const FormFieldSettingsPage = lazy(() =>
  import(/* webpackChunkName: "settings" */ './pages/settings/FormFieldSettingsPage').then(m => ({
    default: m.FormFieldSettingsPage
  }))
);
const TenantBillingSettings = lazy(() =>
  import(/* webpackChunkName: "tenant" */ './pages/tenant/TenantBillingSettings').then(m => ({
    default: m.TenantBillingSettings
  }))
);
// CRM pages
const Contacts = lazy(() =>
  import(/* webpackChunkName: "crm" */ './pages/crm/Contacts').then(m => ({ default: m.Contacts }))
);
const ContactFormPage = lazy(() =>
  import(/* webpackChunkName: "crm" */ './pages/crm/ContactFormPage').then(m => ({ default: m.ContactFormPage }))
);
const ContactDetailPage = lazy(() =>
  import(/* webpackChunkName: "crm" */ './pages/crm/ContactDetailPage').then(m => ({ default: m.ContactDetailPage }))
);
const Deals = lazy(() => import(/* webpackChunkName: "crm" */ './pages/crm/Deals').then(m => ({ default: m.Deals })));
const DealDetailPage = lazy(() =>
  import(/* webpackChunkName: "crm" */ './pages/crm/DealDetailPage').then(m => ({ default: m.DealDetailPage }))
);
const DealFormPage = lazy(() =>
  import(/* webpackChunkName: "crm" */ './pages/crm/DealFormPage').then(m => ({ default: m.DealFormPage }))
);
const Activities = lazy(() =>
  import(/* webpackChunkName: "crm" */ './pages/crm/Activities').then(m => ({ default: m.Activities }))
);
const AssistantPage = lazy(() => assistantPages().then(module => module.loadAssistantPage()));
const CrmDashboard = lazy(() =>
  import(/* webpackChunkName: "crm" */ './pages/crm/Dashboard').then(m => ({ default: m.CrmDashboard }))
);
const CalendarPage = lazy(() =>
  import(/* webpackChunkName: "crm" */ './pages/crm/Calendar').then(m => ({ default: m.CalendarPage }))
);
// Rental pages
const Leases = lazy(() =>
  import(/* webpackChunkName: "rental" */ './pages/rental/Leases').then(m => ({ default: m.Leases }))
);
const LeaseFormPage = lazy(() =>
  import(/* webpackChunkName: "rental" */ './pages/rental/LeaseFormPage').then(m => ({ default: m.LeaseFormPage }))
);
const LeaseDetailPage = lazy(() =>
  import(/* webpackChunkName: "rental" */ './pages/rental/LeaseDetailPage').then(m => ({ default: m.LeaseDetailPage }))
);
// Fin de bail, congés, sorties et contentieux (spec 053)
const LeaseEndingsPage = lazy(() => import(/* webpackChunkName: "rental" */ './pages/rental/LeaseEndingsPage'));
const LeaseNoticesRegisterPage = lazy(
  () => import(/* webpackChunkName: "rental" */ './pages/rental/LeaseNoticesRegisterPage')
);
const LegalCasesPage = lazy(() => import(/* webpackChunkName: "rental" */ './pages/rental/LegalCasesPage'));
const LegalCaseDetailPage = lazy(() => import(/* webpackChunkName: "rental" */ './pages/rental/LegalCaseDetailPage'));
const LegalPartnersPage = lazy(() => import(/* webpackChunkName: "rental" */ './pages/rental/LegalPartnersPage'));
const LeaseExitsPage = lazy(() => import(/* webpackChunkName: "rental" */ './pages/rental/LeaseExitsPage'));
const LeaseRetentionPage = lazy(() => import(/* webpackChunkName: "rental" */ './pages/rental/LeaseRetentionPage'));
const LeaseEndingsCalendarPage = lazy(
  () => import(/* webpackChunkName: "rental" */ './pages/rental/LeaseEndingsCalendarPage')
);
const LeaseEndingsIndicatorsPage = lazy(
  () => import(/* webpackChunkName: "rental" */ './pages/rental/LeaseEndingsIndicatorsPage')
);
const Installments = lazy(() =>
  import(/* webpackChunkName: "rental" */ './pages/rental/Installments').then(m => ({ default: m.Installments }))
);
const InstallmentDetailPage = lazy(() =>
  import(/* webpackChunkName: "rental" */ './pages/rental/InstallmentDetailPage').then(m => ({
    default: m.InstallmentDetailPage
  }))
);
const DirectDebitMandates = lazy(() =>
  import(/* webpackChunkName: "rental" */ './pages/rental/DirectDebitMandates').then(m => ({
    default: m.DirectDebitMandates
  }))
);
const DirectDebitRemittances = lazy(() =>
  import(/* webpackChunkName: "rental" */ './pages/rental/DirectDebitRemittances').then(m => ({
    default: m.DirectDebitRemittances
  }))
);
const DirectDebitRemittanceDetail = lazy(() =>
  import(/* webpackChunkName: "rental" */ './pages/rental/DirectDebitRemittanceDetail').then(m => ({
    default: m.DirectDebitRemittanceDetail
  }))
);
const Payments = lazy(() =>
  import(/* webpackChunkName: "rental" */ './pages/rental/Payments').then(m => ({ default: m.Payments }))
);
const OnlinePayments = lazy(() =>
  import(/* webpackChunkName: "rental" */ './pages/rental/OnlinePayments').then(m => ({ default: m.OnlinePayments }))
);
const Penalties = lazy(() =>
  import(/* webpackChunkName: "rental" */ './pages/rental/Penalties').then(m => ({ default: m.Penalties }))
);
const Deposits = lazy(() =>
  import(/* webpackChunkName: "rental" */ './pages/rental/Deposits').then(m => ({ default: m.Deposits }))
);
const Documents = lazy(() =>
  import(/* webpackChunkName: "rental" */ './pages/rental/Documents').then(m => ({ default: m.Documents }))
);
const PaymentDetailPage = lazy(() =>
  import(/* webpackChunkName: "rental" */ './pages/rental/PaymentDetailPage').then(m => ({
    default: m.PaymentDetailPage
  }))
);
// Maintenance pages
const TicketList = lazy(() =>
  import(/* webpackChunkName: "tenant" */ './pages/tenant/maintenance/TicketList').then(m => ({
    default: m.TicketList
  }))
);
const TicketDetail = lazy(() =>
  import(/* webpackChunkName: "tenant" */ './pages/tenant/maintenance/TicketDetail').then(m => ({
    default: m.TicketDetail
  }))
);
const CreateTicket = lazy(() =>
  import(/* webpackChunkName: "tenant" */ './pages/tenant/maintenance/CreateTicket').then(m => ({
    default: m.CreateTicket
  }))
);
const EditTicket = lazy(() =>
  import(/* webpackChunkName: "tenant" */ './pages/tenant/maintenance/EditTicket').then(m => ({
    default: m.EditTicket
  }))
);
const ManagerTickets = lazy(() =>
  import(/* webpackChunkName: "admin" */ './pages/admin/maintenance/Tickets').then(m => ({ default: m.Tickets }))
);
const ManagerTicketDetail = lazy(() =>
  import(/* webpackChunkName: "admin" */ './pages/admin/maintenance/TicketDetail').then(m => ({
    default: m.TicketDetail
  }))
);
const Vendors = lazy(() =>
  import(/* webpackChunkName: "admin" */ './pages/admin/maintenance/Vendors').then(m => ({ default: m.Vendors }))
);
// Communication pages (email + WhatsApp notifications)
const EmailNotificationsUnifiedPage = lazy(() =>
  import(/* webpackChunkName: "communication" */ './pages/communication/EmailNotificationsUnifiedPage').then(m => ({
    default: m.EmailNotificationsUnifiedPage
  }))
);
const WhatsAppNotificationsPage = lazy(() =>
  import(/* webpackChunkName: "communication" */ './pages/communication/WhatsAppNotificationsPage').then(m => ({
    default: m.WhatsAppNotificationsPage
  }))
);
const WhatsAppGroupMessagePage = lazy(() =>
  import(/* webpackChunkName: "communication" */ './pages/communication/WhatsAppGroupMessagePage').then(m => ({
    default: m.WhatsAppGroupMessagePage
  }))
);
// Newsletter pages
const NewsletterListsPage = lazy(() =>
  import(/* webpackChunkName: "newsletter" */ './pages/newsletter/NewsletterListsPage').then(m => ({
    default: m.NewsletterListsPage
  }))
);
const NewsletterCampaignsPage = lazy(() =>
  import(/* webpackChunkName: "newsletter" */ './pages/newsletter/NewsletterCampaignsPage').then(m => ({
    default: m.NewsletterCampaignsPage
  }))
);
const NewsletterTemplatesPage = lazy(() =>
  import(/* webpackChunkName: "newsletter" */ './pages/newsletter/NewsletterTemplatesPage').then(m => ({
    default: m.NewsletterTemplatesPage
  }))
);
const UnsubscribePage = lazy(() =>
  import(/* webpackChunkName: "newsletter" */ './pages/newsletter/UnsubscribePage').then(m => ({
    default: m.UnsubscribePage
  }))
);
const ConfirmPage = lazy(() =>
  import(/* webpackChunkName: "newsletter" */ './pages/newsletter/ConfirmPage').then(m => ({ default: m.ConfirmPage }))
);
const SubscribePage = lazy(() =>
  import(/* webpackChunkName: "newsletter" */ './pages/newsletter/SubscribePage').then(m => ({
    default: m.SubscribePage
  }))
);
// Client pages
const DocumentTemplates = lazy(() =>
  import(/* webpackChunkName: "documents" */ './pages/documents/DocumentTemplates').then(m => ({
    default: m.DocumentTemplates
  }))
);
const SignaturesPage = lazy(() => import(/* webpackChunkName: "signatures" */ './pages/signatures/SignaturesPage'));
// Notifications persistantes et messagerie interne (lot 3).
const NotificationsPage = lazy(
  () => import(/* webpackChunkName: "notifications" */ './pages/notifications/NotificationsPage')
);
const NotificationJournalPage = lazy(
  () => import(/* webpackChunkName: "notifications" */ './pages/notifications/NotificationJournalPage')
);
const PlatformNotificationJournalPage = lazy(
  () => import(/* webpackChunkName: "notifications" */ './pages/notifications/PlatformNotificationJournalPage')
);
const MessagesRoute = lazy(() => import(/* webpackChunkName: "messages" */ './pages/messages/MessagesRoute'));
// Centre d'aide interne (route unique /aide, ouverte aux portails).
const HelpCenterPage = lazy(() =>
  import(/* webpackChunkName: "pages-help" */ './pages/help/HelpCenterPage').then(m => ({
    default: m.HelpCenterPage
  }))
);
// Transactions page
// Reports page
// Tenant Portal pages
const TenantDashboard = lazy(() => import(/* webpackChunkName: "tenant-portal" */ './pages/TenantPortal/Dashboard'));
const TenantLeaseEnding = lazy(
  () => import(/* webpackChunkName: "tenant-portal" */ './pages/TenantPortal/LeaseEnding')
);
const TenantLease = lazy(() => import(/* webpackChunkName: "tenant-portal" */ './pages/TenantPortal/Lease'));
const TenantPayments = lazy(() => import(/* webpackChunkName: "tenant-portal" */ './pages/TenantPortal/Payments'));
const TenantDeposit = lazy(() => import(/* webpackChunkName: "tenant-portal" */ './pages/TenantPortal/Deposit'));
const TenantMaintenance = lazy(
  () => import(/* webpackChunkName: "tenant-portal" */ './pages/TenantPortal/Maintenance')
);
const TenantDocuments = lazy(() => import(/* webpackChunkName: "tenant-portal" */ './pages/TenantPortal/Documents'));
// Owner Portal pages
const OwnerDashboard = lazy(() => import(/* webpackChunkName: "owner-portal" */ './pages/OwnerPortal/Dashboard'));
const OwnerProperties = lazy(() => import(/* webpackChunkName: "owner-portal" */ './pages/OwnerPortal/Properties'));
const OwnerPropertyDetails = lazy(
  () => import(/* webpackChunkName: "owner-portal" */ './pages/OwnerPortal/PropertyDetails')
);
const OwnerLeaseEndings = lazy(() => import(/* webpackChunkName: "owner-portal" */ './pages/OwnerPortal/LeaseEndings'));
const OwnerLegalCases = lazy(() => import(/* webpackChunkName: "owner-portal" */ './pages/OwnerPortal/LegalCases'));
const OwnerLegalCaseDetail = lazy(
  () => import(/* webpackChunkName: "owner-portal" */ './pages/OwnerPortal/LegalCaseDetail')
);
const OwnerLeases = lazy(() => import(/* webpackChunkName: "owner-portal" */ './pages/OwnerPortal/Leases'));
const OwnerLeaseDetails = lazy(() => import(/* webpackChunkName: "owner-portal" */ './pages/OwnerPortal/LeaseDetails'));
const OwnerRevenues = lazy(() => import(/* webpackChunkName: "owner-portal" */ './pages/OwnerPortal/Revenues'));
const OwnerInstallments = lazy(() => import(/* webpackChunkName: "owner-portal" */ './pages/OwnerPortal/Installments'));
const OwnerPayments = lazy(() => import(/* webpackChunkName: "owner-portal" */ './pages/OwnerPortal/Payments'));
const OwnerAccount = lazy(() => import(/* webpackChunkName: "owner-portal" */ './pages/OwnerPortal/Account'));
const OwnerDeposits = lazy(() => import(/* webpackChunkName: "owner-portal" */ './pages/OwnerPortal/Deposits'));
const OwnerMaintenance = lazy(() => import(/* webpackChunkName: "owner-portal" */ './pages/OwnerPortal/Maintenance'));
const OwnerDocuments = lazy(() => import(/* webpackChunkName: "owner-portal" */ './pages/OwnerPortal/Documents'));
const OwnerReports = lazy(() => import(/* webpackChunkName: "owner-portal" */ './pages/OwnerPortal/Reports'));
const OwnerPreferences = lazy(() => import(/* webpackChunkName: "owner-portal" */ './pages/OwnerPortal/Preferences'));
// Lot P5 : vue patrimoine du portail propriétaire.
const OwnerPatrimoine = lazy(() => import(/* webpackChunkName: "owner-portal" */ './pages/OwnerPortal/Patrimoine'));
const OwnerPatrimoinePropertyDetails = lazy(
  () => import(/* webpackChunkName: "owner-portal" */ './pages/OwnerPortal/PatrimoinePropertyDetails')
);
// Portail copropriétaire (lecture seule)
const CoOwnerLots = lazy(() => import(/* webpackChunkName: "coowner-portal" */ './pages/CoOwnerPortal/Lots'));
const CoOwnerLotAccount = lazy(
  () => import(/* webpackChunkName: "coowner-portal" */ './pages/CoOwnerPortal/LotAccount')
);
const CoOwnerChargeCalls = lazy(
  () => import(/* webpackChunkName: "coowner-portal" */ './pages/CoOwnerPortal/ChargeCalls')
);
const CoOwnerDocuments = lazy(() => import(/* webpackChunkName: "coowner-portal" */ './pages/CoOwnerPortal/Documents'));
const CoOwnerMeetings = lazy(() => import(/* webpackChunkName: "coowner-portal" */ './pages/CoOwnerPortal/Meetings'));
// Lot S5 (besoin 2) : paiements, quittances, suivi mensuel, fiche de la copropriété.
const CoOwnerPayments = lazy(() => import(/* webpackChunkName: "coowner-portal" */ './pages/CoOwnerPortal/Payments'));
const CoOwnerReceipts = lazy(() => import(/* webpackChunkName: "coowner-portal" */ './pages/CoOwnerPortal/Receipts'));
const CoOwnerMonthlyTracking = lazy(
  () => import(/* webpackChunkName: "coowner-portal" */ './pages/CoOwnerPortal/MonthlyTracking')
);
const CoOwnerSyndicateSheet = lazy(
  () => import(/* webpackChunkName: "coowner-portal" */ './pages/CoOwnerPortal/Syndicate')
);
const CoOwnerPortalNotFound = lazy(
  () => import(/* webpackChunkName: "coowner-portal" */ './pages/CoOwnerPortal/PortalNotFound')
);
const OnboardingPage = lazy(() => import(/* webpackChunkName: "onboarding" */ './pages/onboarding/OnboardingPage'));
const HelpFeedbackPage = lazy(() => import(/* webpackChunkName: "admin" */ './pages/admin/HelpFeedbackPage'));

/**
 * Affiche pendant le telechargement d'un chunk de route.
 *
 * Volontairement sans `<Spin>` d'AntD : ce repli est sur le chemin critique de
 * TOUTES les routes (App.tsx l'utilise au-dessus du `<Suspense>` racine), alors
 * que `Spin` n'est utile qu'apres — le temps que le chunk de la route arrive.
 * Importer `Spin` ici mettait son style et son moteur d'animation (~13 Ko brut)
 * dans le chunk d'entree pour un anneau que la plupart des sessions ne voient
 * jamais (chunk deja en cache). Meme raisonnement que le repli sans AntD de
 * `ProtectedRoute` (components/ProtectedRoute.tsx).
 */
const RouteFallback: React.FC = () => (
  <div
    role="status"
    aria-live="polite"
    aria-label={t('Chargement de la page')}
    aria-busy="true"
    style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh' }}
  >
    <div className="it-route-fallback-spinner" />
  </div>
);

/**
 * Le thème est lu une fois, au premier rendu : les variables de `tokens.css`
 * sont résolues à ce moment et ne changent plus (§3.2).
 */
const antdTheme = buildAntdTheme();

/**
 * `componentSize` est le seul levier qui applique `controlHeightLG` a tous les
 * composants AntD d'un coup. Sous 992 px, chaque controle passe donc a 44 px
 * (plancher tactile) et les champs a `fontSizeLG` = 16 px, la regle non
 * negociable du §3.2 contre le zoom automatique d'iOS Safari.
 */
/**
 * Remonte les ecrans a chaque changement de langue.
 *
 * `t()` est une fonction de module et non un hook (voir `i18n/t.ts`) : elle ne
 * reabonne aucun composant. Sans ce remontage, tout ce qui avait ete memorise
 * avant la bascule — colonnes de tableau construites dans un `useMemo`,
 * libelles d'options, formats de date captures a la construction — gardait ses
 * textes francais.
 *
 * Pose ICI, sous <AuthProvider> : plus haut, il aurait aussi remonte la session
 * et rejoue l'appel /me a chaque changement de langue.
 */
function LocalizedScreens({ children }: { children: React.ReactNode }) {
  const { language } = useLanguage();
  return <React.Fragment key={language}>{children}</React.Fragment>;
}

function ThemedApp({ children }: { children: React.ReactNode }) {
  const { isDesktop } = useBreakpoint();
  const { antdLocale, direction } = useLanguage();
  return (
    <ConfigProvider
      theme={antdTheme}
      locale={antdLocale}
      // `direction` bascule toute la bibliotheque AntD en miroir pour l'arabe :
      // menus, Drawer, colonnes de tableau, fleches de pagination.
      direction={direction}
      componentSize={isDesktop ? 'middle' : 'large'}
    >
      {children}
    </ConfigProvider>
  );
}

/**
 * Créé une seule fois, au chargement du module.
 *
 * Le construire dans le rendu en ferait une instance neuve à chaque rendu de
 * `<App>` : le cache serait vidé à chaque fois, et React Query ne servirait
 * plus à rien tout en pesant son poids.
 */
const queryClient = createQueryClient();

/**
 * `/finance/caisse` a longtemps servi deux écrans en même temps — Caisse
 * (sessions de caisse de l'agence) ET, avant le 24 septembre 2026, la pièce
 * de caisse (voir le commentaire près de sa route, plus bas) — si bien qu'un
 * signet ou un lien d'hier peut encore pointer vers
 * `/finance/caisse?chantierId=…`. Un `chantierId` en paramètre de requête
 * n'a de sens que pour la pièce de caisse — l'écran Caisse (sessions,
 * billetage) n'a pas de notion de chantier — donc ce cas précis est renvoyé
 * vers sa vraie destination, `/finance/pieces-de-caisse`, sans toucher à
 * l'écran Caisse lui-même.
 */
function CaisseOuPieceDeCaisse() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const [searchParams] = useSearchParams();
  const chantierId = searchParams.get('chantierId');
  if (chantierId) {
    return <Navigate to={`/tenant/${tenantId}/finance/pieces-de-caisse?chantierId=${chantierId}`} replace />;
  }
  return <Caisse />;
}

function App() {
  return (
    <ErrorBoundary>
      {/* Cache, déduplication et revalidation (§8.4). Au-dessus du routeur :
          le cache doit survivre aux changements d'écran, c'est tout son
          intérêt. */}
      <QueryClientProvider client={queryClient}>
        {/* `locale` francise DatePicker, Pagination, Table, Upload et Empty (§3.5). */}
        <LanguageProvider>
          <ThemedApp>
            {/* <App> fournit message/notification/modal contextualises : les
            fonctions statiques d'AntD ignorent le ConfigProvider depuis la v5
            et s'afficheraient au theme par defaut (§5.7). */}
            <AntApp>
              <FeedbackBridge />
              <AuthProvider>
                {/* Relie la langue affichee au compte connecte. Sous
                <AuthProvider>, seul endroit d'ou la session est visible. */}
                <LanguagePreferenceSync />
                <Router>
                  {/* Every page below is code-split; this boundary covers chunk loading. */}
                  <LocalizedScreens>
                    {/* Accès support (lecture seule) : bandeau au-dessus de toute page,
                    page de refus et pages hors coquille comprises. */}
                    <SupportAccessBanner />
                    <Suspense fallback={<RouteFallback />}>
                      {/* Le `key` remonte les ecrans a chaque changement de langue.
                    `t()` est une fonction de module, pas un hook : elle ne
                    reabonne rien, et sans ce remontage tout ce qui avait ete
                    memorise avant la bascule — colonnes de tableau construites
                    dans un `useMemo`, libelles d'options, formats de date
                    captures a la construction — gardait ses textes francais.
                    Le `key` est pose ICI, sous <AuthProvider> : plus haut, il
                    aurait aussi remonte la session et rejoue le /me a chaque
                    changement de langue. */}
                      <Routes>
                        <Route path="/login" element={<Login />} />
                        <Route path="/register" element={<Register />} />
                        <Route path="/verify-email" element={<VerifyEmail />} />
                        <Route path="/forgot-password" element={<ForgotPassword />} />
                        <Route path="/reset-password" element={<ResetPassword />} />
                        <Route path="/auth/callback" element={<AuthCallback />} />
                        <Route path="/auth/accept-invite" element={<AcceptInvitePage />} />
                        <Route path="/newsletter/unsubscribe" element={<UnsubscribePage />} />
                        <Route path="/newsletter/confirm" element={<ConfirmPage />} />
                        <Route path="/newsletter/subscribe" element={<SubscribePage />} />
                        <Route path="/rapport-proprietaire" element={<OwnerMonthlyReportPage />} />
                        <Route path="/payer" element={<InstallmentPaymentPage />} />
                        <Route path="/payer/statut" element={<InstallmentPaymentStatusPage />} />
                        <Route path="/payer-charges" element={<ChargeCallPaymentPage />} />
                        <Route path="/payer-charges/statut" element={<ChargeCallPaymentStatusPage />} />
                        <Route path="/acces-partage" element={<ExternalAccessViewPage />} />
                        <Route path="/signer/:token" element={<SignaturePage />} />
                        <Route path="/ag-direct" element={<MeetingLivePage />} />
                        {/* Projection de salle : session et agence exigées, mais sans coquille (plein écran). */}
                        <Route
                          element={
                            <ProtectedRoute requireTenant>
                              <Outlet />
                            </ProtectedRoute>
                          }
                        >
                          <Route
                            path="/tenant/:tenantId/syndics/:syndicId/assemblees/:meetingId/projection"
                            element={<SyndicMeetingProjection />}
                          />
                        </Route>
                        {/* Coquille — routes authentifiees. <AppShell> est monte UNE fois et persiste
                      d un ecran a l autre : c est ce que <Outlet/> apporte, la ou les 81 pages
                      remontaient DashboardLayout a chaque navigation (§4.1). */}
                        <Route
                          element={
                            <ProtectedRoute>
                              <AppShell />
                            </ProtectedRoute>
                          }
                        >
                          <Route path="/dashboard" element={<Dashboard />} />
                          {/* Notifications et messagerie : ouvertes aussi aux clients des portails
                        (scope décidé par useNotificationScope) ; l'API filtre chaque accès. */}
                          <Route path="/notifications" element={<NotificationsPage />} />
                          <Route path="/messages" element={<MessagesRoute />} />
                          <Route path="/messages/:conversationId" element={<MessagesRoute />} />
                          <Route path="/aide" element={<HelpCenterPage />} />
                          <Route path="/properties" element={<Properties />} />
                          {/* Fusions du §4.3. Les ecrans disparaissent, les URL en
                        circulation sont redirigees et non cassees.
                        Clients -> CRM Contacts : meme entite, deux listes,
                        deux interfaces. /clients/new etait deja une
                        redirection vers le formulaire de contact CRM.
                        Transactions -> Affaires filtrees par type, Rapports ->
                        Releves : deux pages-passerelles qui n'affichaient
                        qu'un Empty ou des cartes de redirection, au prix de
                        trois clics. */}
                          <Route path="/clients" element={<TenantRedirect to="crm/contacts" />} />
                          <Route path="/clients/new" element={<TenantRedirect to="crm/contacts/new" />} />
                          <Route
                            path="/clients/groups"
                            element={<TenantRedirect to="crm/contacts" keepParams={['group']} />}
                          />
                          <Route path="/transactions" element={<TenantRedirect to="crm/deals" />} />
                          <Route
                            path="/transactions/sales"
                            element={<TenantRedirect to="crm/deals" query={{ type: 'SALE' }} />}
                          />
                          <Route
                            path="/transactions/rentals"
                            element={<TenantRedirect to="crm/deals" query={{ type: 'RENT' }} />}
                          />
                          <Route path="/reports" element={<TenantRedirect to="patrimoine/statements" />} />
                          {/* SettingsLayout n'est plus qu'un <Outlet/> : la coquille
                        lui vient desormais du parent, comme aux autres ecrans. */}
                          <Route path="/settings" element={<SettingsLayout />}>
                            <Route index element={<Navigate to="/settings/profile" replace />} />
                            <Route path="profile" element={<ProfilePage />} />
                          </Route>
                        </Route>
                        {/* Coquille — routes d'agence. requireTenant est active ICI, en un seul point,
                      au lieu de 63 routes a annoter une par une. La prop existait mais
                      n etait passee nulle part : les routes /tenant/:tenantId/* ne verifiaient
                      pas que l agence de l URL etait celle de l utilisateur (§4.1). */}
                        <Route
                          element={
                            <ProtectedRoute requireTenant>
                              <AppShell />
                            </ProtectedRoute>
                          }
                        >
                          <Route path="/tenant/:tenantId/properties" element={<Properties />} />
                          <Route path="/tenant/:tenantId/properties/new" element={<PropertyCreate />} />
                          <Route
                            path="/tenant/:tenantId/properties/visits/calendar"
                            element={<PropertyVisitsCalendar />}
                          />
                          <Route path="/tenant/:tenantId/properties/:id/edit" element={<PropertyEdit />} />
                          <Route path="/tenant/:tenantId/properties/:id" element={<PropertyDetail />} />
                          <Route path="/tenant/:tenantId/patrimoine/*" element={<PatrimoineHome />} />
                          <Route
                            path="/tenant/:tenantId/patrimoine/performance"
                            element={<PatrimoinePerformancePage />}
                          />
                          <Route path="/tenant/:tenantId/patrimoine/work-programs" element={<WorkProgramsPage />} />
                          <Route path="/tenant/:tenantId/patrimoine/plan-tresorerie" element={<CashPlanPage />} />
                          <Route path="/tenant/:tenantId/patrimoine/importation" element={<ImportPatrimoinePage />} />
                          <Route path="/tenant/:tenantId/patrimoine/claims" element={<InsuranceClaimsPage />} />
                          <Route path="/tenant/:tenantId/patrimoine/statements" element={<OwnerStatementsPage />} />
                          <Route
                            path="/tenant/:tenantId/patrimoine/statements/:id"
                            element={<OwnerStatementDetailPage />}
                          />
                          <Route path="/tenant/:tenantId/patrimoine/entities" element={<HoldingEntitiesPage />} />
                          <Route
                            path="/tenant/:tenantId/patrimoine/entities/:entityId"
                            element={<HoldingEntityDetailPage />}
                          />
                          <Route path="/tenant/:tenantId/patrimoine/tax-parameters" element={<TaxParametersPage />} />
                          <Route path="/tenant/:tenantId/patrimoine/external-access" element={<ExternalAccessPage />} />
                          <Route path="/tenant/:tenantId/patrimoine/land" element={<LandRegularizationListPage />} />
                          <Route
                            path="/tenant/:tenantId/patrimoine/land/:regularizationId"
                            element={<LandRegularizationDetailPage />}
                          />
                          <Route path="/tenant/:tenantId/syndics" element={<SyndicsList />} />
                          {/* Route statique avant le layout de fiche : elle doit être déclarée
                          avant `/tenant/:tenantId/syndics/:syndicId` pour que « mandants » ne
                          soit jamais lu comme un identifiant de copropriété. */}
                          <Route path="/tenant/:tenantId/syndics/mandants" element={<SyndicMandatingAgencies />} />
                          {/* Famille « Copropriété » — fiche, lots (et le compte d'un lot,
                        rattaché à l'onglet Lots), prestataires, profils et incidents.
                        Même route de layout que les deux familles suivantes : elle ne
                        change aucune URL, elle pose l'en-tête de la copropriété et la
                        barre d'onglets au-dessus de <Outlet/>. */}
                          <Route element={<SyndicWorkspaceLayout family="copropriete" />}>
                            <Route path="/tenant/:tenantId/syndics/:syndicId" element={<SyndicDetail />} />
                            <Route path="/tenant/:tenantId/syndics/:syndicId/lots" element={<SyndicLots />} />
                            <Route
                              path="/tenant/:tenantId/syndics/:syndicId/lots/:lotId/compte"
                              element={<SyndicOwnerAccount />}
                            />
                            <Route
                              path="/tenant/:tenantId/syndics/:syndicId/prestataires"
                              element={<SyndicProviders />}
                            />
                            <Route
                              path="/tenant/:tenantId/syndics/:syndicId/profils-incidents"
                              element={<SyndicProfilesIncidents />}
                            />
                          </Route>
                          {/* Famille « Finances » — dans l'ordre du flux : budgets, appels de
                        charges, recouvrement, trésorerie, comptabilité. */}
                          <Route element={<SyndicWorkspaceLayout family="finances" />}>
                            <Route path="/tenant/:tenantId/syndics/:syndicId/budgets" element={<SyndicBudgets />} />
                            <Route path="/tenant/:tenantId/syndics/:syndicId/charges" element={<SyndicCharges />} />
                            <Route
                              path="/tenant/:tenantId/syndics/:syndicId/programmation"
                              element={<SyndicChargeSchedules />}
                            />
                            <Route
                              path="/tenant/:tenantId/syndics/:syndicId/suivi-mensuel"
                              element={<SyndicMonthlyTracking />}
                            />
                            <Route path="/tenant/:tenantId/syndics/:syndicId/quittances" element={<SyndicReceipts />} />
                            <Route
                              path="/tenant/:tenantId/syndics/:syndicId/recouvrement"
                              element={<SyndicRecovery />}
                            />
                            <Route path="/tenant/:tenantId/syndics/:syndicId/finances" element={<SyndicFinances />} />
                            <Route
                              path="/tenant/:tenantId/syndics/:syndicId/paiements-en-ligne"
                              element={<SyndicOnlinePayments />}
                            />
                            <Route
                              path="/tenant/:tenantId/syndics/:syndicId/prelevements"
                              element={<SyndicDirectDebit />}
                            />
                            <Route
                              path="/tenant/:tenantId/syndics/:syndicId/prelevements/remises/:remittanceId"
                              element={<SyndicDirectDebitRemittanceDetail />}
                            />
                            <Route
                              path="/tenant/:tenantId/syndics/:syndicId/comptabilite"
                              element={<SyndicAccounting />}
                            />
                          </Route>
                          {/* Famille « Assemblées et documents » — la fiche d'une assemblée
                        reste rattachée à l'onglet Assemblées générales. */}
                          <Route element={<SyndicWorkspaceLayout family="assemblees-documents" />}>
                            <Route path="/tenant/:tenantId/syndics/:syndicId/assemblees" element={<SyndicMeetings />} />
                            <Route
                              path="/tenant/:tenantId/syndics/:syndicId/assemblees/:meetingId"
                              element={<SyndicMeetingDetail />}
                            />
                            <Route path="/tenant/:tenantId/syndics/:syndicId/documents" element={<SyndicDocuments />} />
                          </Route>
                          <Route path="/tenant/:tenantId/collaborators" element={<CollaboratorsList />} />
                          <Route path="/tenant/:tenantId/collaborators/:userId" element={<CollaboratorDetail />} />
                          <Route path="/tenant/:tenantId/invite" element={<InviteCollaborator />} />
                          <Route path="/tenant/:tenantId/invitations" element={<InvitationsList />} />
                          <Route path="/tenant/:tenantId/roles" element={<TenantRolesList />} />
                          <Route path="/tenant/:tenantId/roles/new" element={<TenantRoleEditor />} />
                          <Route path="/tenant/:tenantId/roles/:roleId" element={<TenantRoleEditor />} />
                          <Route path="/tenant/:tenantId/settings" element={<TenantSettings />} />
                          <Route path="/tenant/:tenantId/activity" element={<TenantActivityLog />} />
                          <Route path="/tenant/:tenantId/demarrage" element={<OnboardingPage />} />
                          <Route
                            path="/tenant/:tenantId/admin/help-feedback"
                            element={
                              <ProtectedRoute requiredPermissions="TENANT_AUDIT_VIEW">
                                <HelpFeedbackPage scope="agency" />
                              </ProtectedRoute>
                            }
                          />
                          <Route path="/tenant/:tenantId/settings/finance" element={<AgencyFinanceSettings />} />
                          <Route
                            path="/tenant/:tenantId/settings/abonnement"
                            element={<TenantSubscriptionSettings />}
                          />
                          <Route path="/tenant/:tenantId/settings/formulaires" element={<FormFieldSettingsPage />} />
                          <Route
                            path="/tenant/:tenantId/settings/fin-de-bail"
                            element={
                              <ProtectedRoute requiredPermissions="RENTAL_LEASES_ARCHIVE">
                                <LeaseEndingSettingsPage />
                              </ProtectedRoute>
                            }
                          />
                          <Route path="/tenant/:tenantId/settings/facturation" element={<TenantBillingSettings />} />
                          <Route path="/tenant/:tenantId/documents/templates" element={<DocumentTemplates />} />
                          <Route path="/tenant/:tenantId/signatures" element={<SignaturesPage />} />
                          <Route path="/tenant/:tenantId/notifications-journal" element={<NotificationJournalPage />} />
                          <Route path="/tenant/:tenantId/crm/contacts" element={<Contacts />} />
                          <Route path="/tenant/:tenantId/crm/contacts/new" element={<ContactFormPage />} />
                          <Route path="/tenant/:tenantId/crm/contacts/:contactId" element={<ContactDetailPage />} />
                          <Route path="/tenant/:tenantId/crm/contacts/:contactId/edit" element={<ContactFormPage />} />
                          <Route path="/tenant/:tenantId/crm/deals" element={<Deals />} />
                          <Route path="/tenant/:tenantId/crm/deals/new" element={<DealFormPage />} />
                          <Route path="/tenant/:tenantId/crm/deals/:dealId" element={<DealDetailPage />} />
                          <Route path="/tenant/:tenantId/crm/deals/:dealId/edit" element={<DealFormPage />} />
                          <Route path="/tenant/:tenantId/crm/activities" element={<Activities />} />
                          <Route path="/tenant/:tenantId/assistant" element={<AssistantPage />} />
                          <Route path="/tenant/:tenantId/crm/dashboard" element={<CrmDashboard />} />
                          <Route path="/tenant/:tenantId/crm/calendar" element={<CalendarPage />} />
                          <Route path="/tenant/:tenantId/rental/leases" element={<Leases />} />
                          <Route path="/tenant/:tenantId/rental/leases/new" element={<LeaseFormPage />} />
                          <Route path="/tenant/:tenantId/rental/leases/:leaseId" element={<LeaseDetailPage />} />
                          <Route path="/tenant/:tenantId/rental/leases/:leaseId/edit" element={<LeaseFormPage />} />
                          <Route path="/tenant/:tenantId/rental/lease-endings" element={<LeaseEndingsPage />} />
                          <Route
                            path="/tenant/:tenantId/rental/lease-endings/calendar"
                            element={<LeaseEndingsCalendarPage />}
                          />
                          <Route
                            path="/tenant/:tenantId/rental/lease-endings/indicators"
                            element={<LeaseEndingsIndicatorsPage />}
                          />
                          <Route path="/tenant/:tenantId/rental/notices" element={<LeaseNoticesRegisterPage />} />
                          <Route path="/tenant/:tenantId/rental/exits" element={<LeaseExitsPage />} />
                          <Route
                            path="/tenant/:tenantId/rental/legal-cases"
                            element={
                              <ProtectedRoute requiredPermissions="RENTAL_LITIGATION_VIEW">
                                <LegalCasesPage />
                              </ProtectedRoute>
                            }
                          />
                          <Route
                            path="/tenant/:tenantId/rental/legal-cases/:caseId"
                            element={
                              <ProtectedRoute requiredPermissions="RENTAL_LITIGATION_VIEW">
                                <LegalCaseDetailPage />
                              </ProtectedRoute>
                            }
                          />
                          <Route
                            path="/tenant/:tenantId/rental/legal-partners"
                            element={
                              <ProtectedRoute requiredPermissions="RENTAL_LITIGATION_VIEW">
                                <LegalPartnersPage />
                              </ProtectedRoute>
                            }
                          />
                          <Route
                            path="/tenant/:tenantId/rental/lease-retention"
                            element={
                              <ProtectedRoute requiredPermissions="RENTAL_LEASES_ARCHIVE">
                                <LeaseRetentionPage />
                              </ProtectedRoute>
                            }
                          />
                          <Route path="/tenant/:tenantId/rental/installments" element={<Installments />} />
                          <Route
                            path="/tenant/:tenantId/rental/installments/:installmentId"
                            element={<InstallmentDetailPage />}
                          />
                          <Route path="/tenant/:tenantId/rental/payments" element={<Payments />} />
                          <Route path="/tenant/:tenantId/rental/online-payments" element={<OnlinePayments />} />
                          <Route path="/tenant/:tenantId/rental/direct-debit" element={<DirectDebitMandates />} />
                          <Route
                            path="/tenant/:tenantId/rental/direct-debit/remittances"
                            element={<DirectDebitRemittances />}
                          />
                          <Route
                            path="/tenant/:tenantId/rental/direct-debit/remittances/:remittanceId"
                            element={<DirectDebitRemittanceDetail />}
                          />
                          <Route path="/tenant/:tenantId/rental/payments/:paymentId" element={<PaymentDetailPage />} />
                          {/*
                        Finance. Les écrans d'un même flux partagent une route
                        de layout (FinanceWorkspaceLayout) qui pose l'en-tête
                        de la famille et ses onglets au-dessus de <Outlet/> :
                        aucune URL ne change. Les familles et leurs onglets
                        sont décrits dans `navigation/finance-workspaces.tsx`.
                        Les sous-routes de détail sont rangées avec leur liste,
                        pour garder les onglets visibles et actifs.
                      */}
                          {/* Caisse et trésorerie. */}
                          <Route element={<FinanceWorkspaceLayout family="caisse-tresorerie" />}>
                            <Route path="/tenant/:tenantId/finance/caisse" element={<CaisseOuPieceDeCaisse />} />
                            <Route path="/tenant/:tenantId/finance/tresorerie" element={<Tresorerie />} />
                            {/*
                          La pièce de caisse (dépense en espèces imputée à un
                          chantier) a longtemps partagé `/finance/caisse` avec
                          l'écran Caisse ci-dessus — à égalité de route, React
                          Router garde la première déclarée, donc cet écran
                          n'était jamais rendu. Adresse propre depuis le 24
                          septembre 2026 : `/finance/pieces-de-caisse`, avec
                          `?chantierId=` en préselection depuis
                          `ChantierDetail.tsx`, comme les factures fournisseurs
                          voyagent en paramètre de requête (`?fournisseur=`) et
                          non dans le chemin. Rattachée à l'onglet Caisse par
                          son `activeFor` : c'est un document de la caisse,
                          pas une fiche de chantier.
                        */}
                            <Route path="/tenant/:tenantId/finance/pieces-de-caisse" element={<PieceDeCaisse />} />
                          </Route>
                          <Route element={<FinanceWorkspaceLayout family="saisie-validation" />}>
                            <Route path="/tenant/:tenantId/finance/validation" element={<FileDeValidation />} />
                            {/*
                          Importation. Un seul menu, une seule adresse : la
                          nature du document se choisit DANS l'ecran, pas dans
                          l'URL. Rien n'y est propre a une nature, et la
                          huitieme s'ajoutera par un descripteur de
                          `lib/importation/natures.ts` sans toucher a cette
                          route.
                        */}
                            <Route path="/tenant/:tenantId/finance/importation" element={<Importation />} />
                          </Route>
                          {/* Ancienne adresse à onglets `?tab=` : redirigée vers la sous-page. */}
                          <Route path="/tenant/:tenantId/finance/comptabilite" element={<Comptabilite />} />
                          <Route element={<FinanceWorkspaceLayout family="comptabilite" />}>
                            <Route
                              path="/tenant/:tenantId/finance/comptabilite/journal"
                              element={
                                <ProtectedRoute requiredPermissions="FINANCE_REPORTS_READ">
                                  <ComptabiliteJournal />
                                </ProtectedRoute>
                              }
                            />
                            <Route
                              path="/tenant/:tenantId/finance/comptabilite/grand-livre"
                              element={
                                <ProtectedRoute requiredPermissions="FINANCE_REPORTS_READ">
                                  <ComptabiliteGrandLivre />
                                </ProtectedRoute>
                              }
                            />
                            <Route
                              path="/tenant/:tenantId/finance/comptabilite/balance"
                              element={
                                <ProtectedRoute requiredPermissions="FINANCE_REPORTS_READ">
                                  <ComptabiliteBalance />
                                </ProtectedRoute>
                              }
                            />
                            <Route
                              path="/tenant/:tenantId/finance/comptabilite/mandants"
                              element={
                                <ProtectedRoute requiredPermissions="FINANCE_REPORTS_READ">
                                  <ComptabiliteMandants />
                                </ProtectedRoute>
                              }
                            />
                          </Route>
                          <Route element={<FinanceWorkspaceLayout family="facturation-balances" />}>
                            <Route path="/tenant/:tenantId/finance/facturation" element={<Facturation />} />
                            <Route
                              path="/tenant/:tenantId/finance/balance-clients"
                              element={
                                <ProtectedRoute requiredPermissions="FINANCE_REPORTS_READ">
                                  <BalanceClients />
                                </ProtectedRoute>
                              }
                            />
                            <Route
                              path="/tenant/:tenantId/finance/balance-agee"
                              element={
                                <ProtectedRoute requiredPermissions="FINANCE_REPORTS_READ">
                                  <BalanceAgee />
                                </ProtectedRoute>
                              }
                            />
                          </Route>
                          <Route element={<FinanceWorkspaceLayout family="reversements-commissions" />}>
                            <Route path="/tenant/:tenantId/finance/owner-accounts" element={<ComptesProprietaires />} />
                            <Route
                              path="/tenant/:tenantId/finance/owner-accounts/:ownerClientId"
                              element={<CompteProprietaire />}
                            />
                            <Route path="/tenant/:tenantId/finance/associations" element={<Associations />} />
                            <Route
                              path="/tenant/:tenantId/finance/associations/:partnershipId"
                              element={<Association />}
                            />
                            <Route path="/tenant/:tenantId/finance/commissions" element={<CommissionsAgents />} />
                          </Route>
                          {/* Relevé d'un compte de tiers : ouvert depuis la balance
                        clients, la balance âgée ET la balance fournisseurs, il
                        n'appartient à aucune famille et reste hors onglets. */}
                          <Route
                            path="/tenant/:tenantId/finance/comptes/:accountId"
                            element={
                              <ProtectedRoute requiredPermissions="FINANCE_ACCOUNTS_READ">
                                <Releve />
                              </ProtectedRoute>
                            }
                          />
                          <Route element={<FinanceWorkspaceLayout family="fournisseurs-commandes" />}>
                            <Route path="/tenant/:tenantId/finance/fournisseurs" element={<Fournisseurs />} />
                            {/*
                          Le fournisseur voyage en PARAMETRE DE REQUETE
                          (`?fournisseur=`), et non dans le chemin : cet ecran
                          porte son propre selecteur et s'ouvre legitimement sans
                          fournisseur choisi. La liste des fournisseurs pointe
                          vers cette adresse depuis toujours ; c'est la route
                          declaree ici qui avait une autre forme, si bien que
                          cliquer un fournisseur ne menait nulle part. Corrige le
                          19 septembre 2026. Rattachee a l'onglet Fournisseurs
                          par son `activeFor`.
                        */}
                            <Route
                              path="/tenant/:tenantId/finance/factures-fournisseurs"
                              element={<FactureFournisseur />}
                            />
                            {/*
                          Lot 3. L'ordre compte : « nouveau » AVANT
                          « :orderId », sinon React Router rangerait le mot
                          « nouveau » dans le parametre et l'ecran chercherait un
                          bon de commande qui n'existe pas. Le classement de
                          React Router par specificite ne departage pas un
                          segment fixe d'un segment variable au meme rang.
                        */}
                            <Route path="/tenant/:tenantId/finance/bons-de-commande" element={<BonsDeCommande />} />
                            <Route
                              path="/tenant/:tenantId/finance/bons-de-commande/nouveau"
                              element={<BonDeCommande />}
                            />
                            <Route
                              path="/tenant/:tenantId/finance/bons-de-commande/:orderId"
                              element={<BonDeCommande />}
                            />
                            <Route
                              path="/tenant/:tenantId/finance/fournisseurs/balance"
                              element={<BalanceFournisseurs />}
                            />
                          </Route>
                          <Route path="/tenant/:tenantId/finance/retenues" element={<RetenuesDeGarantie />} />
                          <Route element={<FinanceWorkspaceLayout family="suivi-chantiers" />}>
                            <Route path="/tenant/:tenantId/finance/chantiers" element={<Chantiers />} />
                            {/* Chef de chantier : avancement physique, sans aucun montant. */}
                            <Route
                              path="/tenant/:tenantId/finance/avancement-chantiers"
                              element={
                                <ProtectedRoute
                                  requiredPermissions={['FINANCE_SITE_PROGRESS_RECORD', 'FINANCE_ACCOUNTS_READ']}
                                  anyPermission
                                >
                                  <AvancementChantiers />
                                </ProtectedRoute>
                              }
                            />
                            <Route path="/tenant/:tenantId/finance/chantiers/:siteId" element={<ChantierDetail />} />
                            <Route
                              path="/tenant/:tenantId/finance/chantiers/:siteId/budget"
                              element={<BudgetChantier />}
                            />
                            <Route
                              path="/tenant/:tenantId/finance/chantiers/:siteId/stock"
                              element={<StockChantier />}
                            />
                            <Route
                              path="/tenant/:tenantId/finance/chantiers/:siteId/cloture"
                              element={<ClotureChantier />}
                            />
                            <Route
                              path="/tenant/:tenantId/finance/tableau-de-bord-chantiers"
                              element={<TableauDeBordChantiers />}
                            />
                            {/* Lot 4 : les baux de terrain. L'identifiant du bail
                          voyage dans le CHEMIN, et c'est bien ce que l'ecran
                          lit — verifie par un test de navigation dedie du cote
                          de l'ecran, apres deux occurrences du defaut inverse
                          aux lots 2 et 3. */}
                            <Route path="/tenant/:tenantId/finance/baux-terrain" element={<BauxDeTerrain />} />
                            <Route
                              path="/tenant/:tenantId/finance/baux-terrain/:landLeaseId"
                              element={<BailDeTerrain />}
                            />
                          </Route>
                          <Route element={<FinanceWorkspaceLayout family="gestion-stock" />}>
                            <Route path="/tenant/:tenantId/finance/stock" element={<Stock />} />
                            <Route path="/tenant/:tenantId/finance/stock/magasin" element={<StockMagasin />} />
                            <Route path="/tenant/:tenantId/finance/stock/inventaire" element={<StockInventaire />} />
                            <Route path="/tenant/:tenantId/finance/stock/preneurs" element={<StockPreneurs />} />
                            <Route path="/tenant/:tenantId/finance/stock/controle" element={<StockControle />} />
                            <Route path="/tenant/:tenantId/finance/stock/parametrage" element={<StockReferentiel />} />
                            <Route
                              path="/tenant/:tenantId/finance/stock/comptages-terrain"
                              element={<StockComptagesTerrain />}
                            />
                            <Route path="/tenant/:tenantId/finance/stock/whatsapp" element={<StockWhatsapp />} />
                          </Route>
                          <Route path="/tenant/:tenantId/finance/salaires" element={<Salaires />} />
                          <Route path="/tenant/:tenantId/finance/salaires/:employeeId" element={<Salarie />} />
                          <Route path="/tenant/:tenantId/finance/tacherons" element={<Tacherons />} />
                          <Route path="/tenant/:tenantId/finance/tacherons/:contractorId" element={<Tacheron />} />
                          <Route path="/tenant/:tenantId/sales" element={<SalesDashboard />} />
                          <Route path="/tenant/:tenantId/sales/mandates" element={<SaleMandates />} />
                          <Route path="/tenant/:tenantId/sales/mandates/:id" element={<SaleMandateDetail />} />
                          <Route path="/tenant/:tenantId/sales/agreements/:id" element={<SaleAgreementDetail />} />
                          <Route path="/tenant/:tenantId/sales/commissions" element={<SaleCommissions />} />
                          <Route path="/tenant/:tenantId/maintenance" element={<TicketList />} />
                          <Route path="/tenant/:tenantId/maintenance/new" element={<CreateTicket />} />
                          <Route path="/tenant/:tenantId/maintenance/:ticketId/edit" element={<EditTicket />} />
                          <Route path="/tenant/:tenantId/maintenance/:ticketId" element={<TicketDetail />} />
                          <Route path="/tenant/:tenantId/admin/maintenance/tickets" element={<ManagerTickets />} />
                          <Route
                            path="/tenant/:tenantId/admin/maintenance/tickets/:ticketId"
                            element={<ManagerTicketDetail />}
                          />
                          <Route path="/tenant/:tenantId/admin/maintenance/vendors" element={<Vendors />} />
                          <Route
                            path="/tenant/:tenantId/communication/email-notifications"
                            element={<EmailNotificationsUnifiedPage />}
                          />
                          <Route
                            path="/tenant/:tenantId/communication/whatsapp-notifications"
                            element={<WhatsAppNotificationsPage />}
                          />
                          <Route
                            path="/tenant/:tenantId/communication/whatsapp-group-message"
                            element={<WhatsAppGroupMessagePage />}
                          />
                          <Route
                            path="/tenant/:tenantId/email-notifications"
                            element={<EmailNotificationsUnifiedPage />}
                          />
                          <Route path="/tenant/:tenantId/newsletter/lists" element={<NewsletterListsPage />} />
                          <Route path="/tenant/:tenantId/newsletter/campaigns" element={<NewsletterCampaignsPage />} />
                          <Route path="/tenant/:tenantId/newsletter/templates" element={<NewsletterTemplatesPage />} />
                        </Route>
                        {/* Coquille — administration de la plateforme. */}
                        <Route
                          element={
                            <ProtectedRoute requiredRole="SUPER_ADMIN">
                              <AppShell />
                            </ProtectedRoute>
                          }
                        >
                          {/* `/admin` seul n'a pas d'écran : on ouvre la liste des agences. */}
                          <Route path="/admin" element={<Navigate to="/admin/tenants" replace />} />
                          <Route path="/admin/tenants" element={<TenantsList />} />
                          <Route path="/admin/tenants/new" element={<TenantCreate />} />
                          <Route path="/admin/tenants/:tenantId" element={<TenantDetail />} />
                          <Route path="/admin/tenants/:tenantId/edit" element={<TenantEdit />} />
                          <Route
                            path="/admin/tenants/:tenantId/collaborators/:userId"
                            element={<AdminCollaboratorDetail />}
                          />
                          <Route
                            path="/admin/tenants/:tenantId/collaborators/invite"
                            element={<AdminInviteCollaborator />}
                          />
                          <Route path="/admin/statistics" element={<Statistics />} />
                          <Route path="/admin/audit" element={<AuditLogs />} />
                          <Route path="/admin/notifications" element={<PlatformNotificationJournalPage />} />
                          <Route path="/admin/ai-settings" element={<AiSettingsPage />} />
                          <Route path="/admin/help-feedback" element={<HelpFeedbackPage scope="platform" />} />
                          <Route path="/admin/roles-permissions" element={<RolesPermissions />} />
                        </Route>
                        {/* Property Routes */}
                        {/* Legacy route for backward compatibility */}
                        {/* Admin Routes */}
                        {/* Tenant Routes */}
                        {/* Client Routes */}
                        {/* CRM Routes */}
                        {/* Rental Management Routes */}
                        {/* Maintenance Routes */}
                        {/* Manager Maintenance Routes */}
                        {/* Communication: email + WhatsApp notifications */}
                        {/* Transactions Routes */}
                        {/* Reports Route */}
                        {/* Portail locataire — meme coquille que le reste (§4.1).
                      La sidebar de 256 px et le drawer de ce portail sont
                      supprimes : quatre onglets couvrent ses six destinations,
                      et son usage est 100 % mobile (§4.2). */}
                        <Route
                          path="/tenant"
                          element={
                            <ProtectedRoute>
                              <AppShell />
                            </ProtectedRoute>
                          }
                        >
                          <Route index element={<TenantDashboard />} />
                          <Route path="lease" element={<TenantLease />} />
                          <Route path="lease-ending" element={<TenantLeaseEnding />} />
                          <Route path="payments" element={<TenantPayments />} />
                          <Route path="deposit" element={<TenantDeposit />} />
                          <Route path="maintenance" element={<TenantMaintenance />} />
                          <Route path="documents" element={<TenantDocuments />} />
                        </Route>
                        {/* Portail proprietaire — meme coquille. La garde defensive
                      qui manquait a OwnerPortal/Layout est desormais posee par
                      <AppShell> pour les deux portails a la fois (§4.3). */}
                        <Route
                          path="/owner"
                          element={
                            <ProtectedRoute>
                              <AppShell />
                            </ProtectedRoute>
                          }
                        >
                          <Route index element={<OwnerDashboard />} />
                          <Route path="properties" element={<OwnerProperties />} />
                          <Route path="properties/:id" element={<OwnerPropertyDetails />} />
                          <Route path="leases" element={<OwnerLeases />} />
                          <Route path="leases/:id" element={<OwnerLeaseDetails />} />
                          <Route path="lease-endings" element={<OwnerLeaseEndings />} />
                          <Route path="legal-cases" element={<OwnerLegalCases />} />
                          <Route path="legal-cases/:caseId" element={<OwnerLegalCaseDetail />} />
                          <Route path="revenues" element={<OwnerRevenues />} />
                          <Route path="installments" element={<OwnerInstallments />} />
                          <Route path="payments" element={<OwnerPayments />} />
                          <Route path="account" element={<OwnerAccount />} />
                          <Route path="deposits" element={<OwnerDeposits />} />
                          <Route path="maintenance" element={<OwnerMaintenance />} />
                          <Route path="documents" element={<OwnerDocuments />} />
                          <Route path="reports" element={<OwnerReports />} />
                          <Route path="preferences" element={<OwnerPreferences />} />
                          <Route path="patrimoine" element={<OwnerPatrimoine />} />
                          <Route path="patrimoine/:propertyId" element={<OwnerPatrimoinePropertyDetails />} />
                        </Route>
                        {/* Portail copropriétaire — même coquille, lecture seule.
                      Ouvert par l'invitation « Inviter au portail » de la fiche
                      propriétaire d'un lot ; l'API filtre par agence et par
                      contact, l'écran ne fait qu'afficher. */}
                        <Route
                          path="/copropriete"
                          element={
                            <ProtectedRoute>
                              <AppShell />
                            </ProtectedRoute>
                          }
                        >
                          <Route index element={<CoOwnerLots />} />
                          <Route path="lots/:lotId" element={<CoOwnerLotAccount />} />
                          {/* Forme de l'adresse côté gestion (…/lots/<id>/compte) : même écran. */}
                          <Route path="lots/:lotId/compte" element={<CoOwnerLotAccount />} />
                          <Route path="appels" element={<CoOwnerChargeCalls />} />
                          <Route path="documents" element={<CoOwnerDocuments />} />
                          <Route path="assemblees" element={<CoOwnerMeetings />} />
                          {/* Lot S5 (besoin 2) */}
                          <Route path="paiements" element={<CoOwnerPayments />} />
                          <Route path="quittances" element={<CoOwnerReceipts />} />
                          <Route path="suivi-mensuel" element={<CoOwnerMonthlyTracking />} />
                          <Route path="ma-copropriete" element={<CoOwnerSyndicateSheet />} />
                          {/* Pas de page de détail d'AG ni de document : toute autre
                        adresse du portail le dit, dans la coquille du portail. */}
                          <Route path="*" element={<CoOwnerPortalNotFound />} />
                        </Route>
                        {/* User Settings & Profile Routes */}
                        <Route path="/" element={<Navigate to="/dashboard" replace />} />
                        {/* Route attrape-tout. Sans elle, toute URL non reconnue
                      affichait une page blanche, sans erreur ni redirection
                      (§4.3) — c'etait le cas de /properties/categories, promise
                      par le menu public et jamais implementee. */}
                        {/* Atelier de vérification visuelle. `import.meta.env.DEV`
                        est remplacé par `false` au build : Vite élimine alors
                        la branche entière, et l'import dynamique avec elle. Le
                        module n'existe pas en production, la route non plus. */}
                        {Atelier && <Route path="/atelier/*" element={<Atelier />} />}
                        <Route path="*" element={<NotFound />} />
                      </Routes>
                    </Suspense>
                  </LocalizedScreens>
                </Router>
              </AuthProvider>
            </AntApp>
          </ThemedApp>
        </LanguageProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}

export default App;
