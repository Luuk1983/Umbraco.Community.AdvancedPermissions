using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Umbraco.Cms.Api.Common.OpenApi;
using Umbraco.Cms.Core.Composing;
using Umbraco.Cms.Core.DependencyInjection;
using Umbraco.Cms.Core.Notifications;
using Umbraco.Cms.Core.Services;
using Umbraco.Extensions;
using Umbraco.Community.AdvancedPermissions.Api.Swagger;
using Umbraco.Community.AdvancedPermissions.Caching;
using Umbraco.Community.AdvancedPermissions.Core.Interfaces;
using Umbraco.Community.AdvancedPermissions.Core.Services;
using Umbraco.Community.AdvancedPermissions.Data.Context;
using Umbraco.Community.AdvancedPermissions.Data.Repositories;
using Umbraco.Community.AdvancedPermissions.Data.Migrations;
using Umbraco.Community.AdvancedPermissions.Filters;
using Umbraco.Community.AdvancedPermissions.Migrations;
using Umbraco.Community.AdvancedPermissions.Notifications;
using Umbraco.Community.AdvancedPermissions.Preview;
using Umbraco.Community.AdvancedPermissions.Security;
using Umbraco.Community.AdvancedPermissions.ServerEvents;
using Umbraco.Community.AdvancedPermissions.Services;
using Umbraco.Community.AdvancedPermissions.Services.StartNodes;

namespace Umbraco.Community.AdvancedPermissions.Composing;

/// <summary>
/// Registers all services, repositories, and notification handlers for the Advanced Security package.
/// </summary>
/// <remarks>
/// <para>
/// The EF Core DbContext is registered using <c>AddUmbracoDbContext</c> for the appropriate
/// database provider (SQL Server or SQLite), determined by the
/// <c>ConnectionStrings:umbracoDbDSN_ProviderName</c> configuration value.
/// </para>
/// <para>
/// The native <see cref="IContentPermissionService"/> is replaced by
/// <see cref="AdvancedContentPermissionService"/> using <c>AddUnique</c>, making the
/// Advanced Security system the sole authority for all content permission decisions.
/// </para>
/// </remarks>
public sealed class AdvancedPermissionsComposer : IComposer
{
    /// <inheritdoc />
    public void Compose(IUmbracoBuilder builder)
    {
        RegisterDbContext(builder);
        RegisterServices(builder);
        RegisterNotificationHandlers(builder);
        RegisterSwaggerHandlers(builder);
    }

    /// <summary>
    /// Scopes the default OpenAPI schema and operation ID handlers to this package's namespace
    /// so the generated management-API Swagger document exposes short, stable names
    /// (e.g. <c>getRoles</c> instead of <c>getUmbracoManagementApiV1AdvancedPermissionsRoles</c>),
    /// which keeps the hey-api generated TypeScript client readable.
    /// </summary>
    private static void RegisterSwaggerHandlers(IUmbracoBuilder builder)
    {
        builder.Services.AddSingleton<ISchemaIdHandler, AdvancedPermissionsSchemaIdHandler>();
        builder.Services.AddSingleton<IOperationIdHandler, AdvancedPermissionsOperationIdHandler>();
    }

    /// <summary>
    /// Registers the EF Core DbContext for the database provider configured in appsettings.
    /// </summary>
    /// <remarks>
    /// <c>AddUmbracoDbContext</c> registers <c>IDbContextFactory&lt;TDerived&gt;</c> and a scoped
    /// <c>TDerived</c> instance. The adapter bridges the derived factory to the base type so that
    /// singleton services can use <c>IDbContextFactory&lt;AdvancedPermissionsDbContext&gt;</c>.
    /// </remarks>
    /// <param name="builder">The Umbraco builder.</param>
    private static void RegisterDbContext(IUmbracoBuilder builder)
    {
        var providerName = builder.Config["ConnectionStrings:umbracoDbDSN_ProviderName"]
            ?? "Microsoft.Data.Sqlite";

        if (providerName.Contains("SqlClient", StringComparison.OrdinalIgnoreCase))
        {
            builder.Services.AddUmbracoDbContext<AdvancedPermissionsDbContextSqlServer>(
                (sp, optionsBuilder, _, _) => optionsBuilder.UseUmbracoDatabaseProvider(sp),
                shareUmbracoConnection: true);

            builder.Services.AddScoped<AdvancedPermissionsDbContext>(sp =>
                sp.GetRequiredService<AdvancedPermissionsDbContextSqlServer>());

            builder.Services.AddSingleton<IDbContextFactory<AdvancedPermissionsDbContext>>(sp =>
                new DbContextFactoryAdapter<AdvancedPermissionsDbContextSqlServer>(
                    sp.GetRequiredService<IDbContextFactory<AdvancedPermissionsDbContextSqlServer>>()));
        }
        else
        {
            builder.Services.AddUmbracoDbContext<AdvancedPermissionsDbContextSqlite>(
                (sp, optionsBuilder, _, _) => optionsBuilder.UseUmbracoDatabaseProvider(sp),
                shareUmbracoConnection: true);

            builder.Services.AddScoped<AdvancedPermissionsDbContext>(sp =>
                sp.GetRequiredService<AdvancedPermissionsDbContextSqlite>());

            builder.Services.AddSingleton<IDbContextFactory<AdvancedPermissionsDbContext>>(sp =>
                new DbContextFactoryAdapter<AdvancedPermissionsDbContextSqlite>(
                    sp.GetRequiredService<IDbContextFactory<AdvancedPermissionsDbContextSqlite>>()));
        }
    }

    /// <summary>
    /// Registers the core services, repositories, and cache.
    /// </summary>
    /// <param name="builder">The Umbraco builder.</param>
    private static void RegisterServices(IUmbracoBuilder builder)
    {
        // Repository — singleton because it uses IDbContextFactory for short-lived contexts
        builder.Services.AddSingleton<IAdvancedPermissionRepository, AdvancedPermissionRepository>();

        // Pure resolver — stateless, singleton
        builder.Services.AddSingleton<IPermissionResolver, PermissionResolver>();

        // Two-level cache — singleton, wraps Umbraco's RuntimeCache
        builder.Services.AddSingleton<AdvancedPermissionCache>();

        // Main permission service — singleton (no scoped state, uses async repo + cache)
        builder.Services.AddSingleton<IAdvancedPermissionService, AdvancedPermissionService>();

        // Replace Umbraco's built-in IContentPermissionService with our implementation
        builder.Services.AddUnique<IContentPermissionService, AdvancedContentPermissionService>();

        // Doc-type permissions
        builder.Services.AddSingleton<IDocTypePermissionRepository, DocTypePermissionRepository>();
        builder.Services.AddSingleton<IDocTypePermissionResolver, DocTypePermissionResolver>();
        builder.Services.AddSingleton<DocTypePermissionCache>();
        builder.Services.AddSingleton<IDocTypePermissionService, DocTypePermissionService>();

        // The same service for the endpoints about create rules, which must not notice the rules for one document
        // type in the same table. It wraps whatever is registered above, also a replacement.
        builder.Services.AddKeyedSingleton<IDocTypePermissionService, CreateRuleService>(CreateRuleService.ServiceKey);

        // Saves general rules and rules for one document type together
        builder.Services.AddSingleton<IPermissionRuleRepository, PermissionRuleRepository>();
        builder.Services.AddSingleton<PermissionRuleService>();

        // Start nodes for the viewers (issue #66): reads Umbraco's combined start nodes, never enforces.
        builder.Services.AddSingleton<IStartNodeAccessService, StartNodeAccessService>();

        // Who may change or see what in the management screens. Users-section access alone is not enough:
        // this applies Umbraco's own delegation rules for user groups. Stateless — it reads the current user
        // per call through the accessor — so a singleton is safe.
        builder.Services.AddSingleton<IPermissionManagementAuthorizer, PermissionManagementAuthorizer>();

        // Website preview (Umbraco 17.7.2+) decides draft access from native group permissions, bypassing
        // IContentPermissionService. Replace that check with one that uses this package's Read verdict.
        // On older Umbraco versions the hook does not exist and nothing is registered.
        PreviewAccessHook.Register(builder.Services, PreviewAccessHook.FindUmbracoHook());

        // Register the IContentTypeFilter that enforces doc-type create restrictions in
        // Umbraco's allowed-children / allowed-at-root pipelines.
        builder.ContentTypeFilters().Append<DocTypeCreateContentTypeFilter>();

        // "Save and publish" on a new page: Umbraco asks about the page above, not about the type of the new one.
        builder.Services.Configure<MvcOptions>(options => options.Conventions.Add(new NewPagePublishConvention()));

        // Server events: publish this package's changes on Umbraco's built-in hub. The authorizer
        // is what makes the sources reachable at all — core delivers no source that no authorizer
        // claims — so this line and AdvancedPermissionsEventAuthorizer are the whole access story.
        builder.EventSourceAuthorizers().Append<AdvancedPermissionsEventAuthorizer>();
    }

    /// <summary>
    /// Registers Umbraco notification handlers for migration and cache invalidation.
    /// </summary>
    /// <param name="builder">The Umbraco builder.</param>
    private static void RegisterNotificationHandlers(IUmbracoBuilder builder)
    {
        // 1. Apply EF Core schema migrations (schema must exist before data import)
        builder.AddNotificationAsyncHandler<UmbracoApplicationStartingNotification, AdvancedPermissionsDatabaseMigration>();

        // 2. Import native Umbraco permissions on first boot (runs after schema migration)
        builder.AddNotificationAsyncHandler<UmbracoApplicationStartingNotification, AdvancedPermissionsDataImport>();

        // 3. Heal installs that stored verbs the package no longer manages — e.g. Umbraco's
        //    Umb.Document.PropertyValue.* default permissions that an earlier package version copied
        //    verbatim into our store. Idempotent; runs after schema migration.
        builder.AddNotificationAsyncHandler<UmbracoApplicationStartingNotification, UnrecognizedVerbCleanup>();

        // Invalidate caches when content structure or user/group membership changes
        builder.AddNotificationHandler<ContentMovedNotification, AdvancedPermissionCacheInvalidator>();
        builder.AddNotificationHandler<ContentMovedToRecycleBinNotification, AdvancedPermissionCacheInvalidator>();
        builder.AddNotificationHandler<UserGroupSavedNotification, AdvancedPermissionCacheInvalidator>();
        builder.AddNotificationHandler<UserSavedNotification, AdvancedPermissionCacheInvalidator>();

        // Clean up orphaned permission entries when content is permanently deleted.
        // ContentDeletedNotification fires per-item even during "empty recycle bin", so a
        // separate ContentEmptiedRecycleBinNotification handler is not needed.
        builder.AddNotificationAsyncHandler<ContentDeletedNotification, AdvancedPermissionCleanup>();

        // Clean up orphaned permission entries when a user group is deleted.
        builder.AddNotificationAsyncHandler<UserGroupDeletedNotification, AdvancedPermissionCleanup>();

        // Seed root permission entries for newly created user groups
        builder.AddNotificationAsyncHandler<UserGroupSavedNotification, UserGroupPermissionSeeder>();

        // Doc-type permission cache invalidation
        builder.AddNotificationHandler<ContentMovedNotification, DocTypePermissionCacheInvalidator>();
        builder.AddNotificationHandler<ContentMovedToRecycleBinNotification, DocTypePermissionCacheInvalidator>();
        builder.AddNotificationHandler<UserGroupSavedNotification, DocTypePermissionCacheInvalidator>();
        builder.AddNotificationHandler<UserSavedNotification, DocTypePermissionCacheInvalidator>();
        builder.AddNotificationHandler<ContentTypeSavedNotification, DocTypePermissionCacheInvalidator>();

        // Doc-type permission cleanup on permanent deletion
        builder.AddNotificationAsyncHandler<ContentDeletedNotification, DocTypePermissionCleanup>();
        builder.AddNotificationAsyncHandler<ContentTypeDeletedNotification, DocTypePermissionCleanup>();
        builder.AddNotificationAsyncHandler<UserGroupDeletedNotification, DocTypePermissionCleanup>();

        // Server-event handlers. Every notification below is also handled by a cache invalidator
        // above, and a client that refetched on an event which overtook that invalidation would read
        // the snapshot the change replaced and, having consumed its one notification, never ask
        // again. What guarantees the invalidation goes first is NOT the order of these lines:
        // Umbraco's EventAggregator runs every synchronous INotificationHandler for a notification
        // before any asynchronous INotificationAsyncHandler (Publish calls PublishNotifications and
        // then PublishNotificationsAsync). The invalidators are synchronous and these handlers are
        // asynchronous, so the invalidators always win, wherever these lines sit. Registration order
        // does still decide the order among the asynchronous handlers (the orphan cleanup and the
        // user-group seeder above), so they stay last: harmless, and right if an invalidator ever
        // becomes asynchronous. Do not move them up.
        builder.AddNotificationAsyncHandler<AdvancedPermissionsChangedNotification, AdvancedPermissionsServerEventHandler>();
        builder.AddNotificationAsyncHandler<DocTypePermissionsChangedNotification, AdvancedPermissionsServerEventHandler>();
        builder.AddNotificationAsyncHandler<UserGroupSavedNotification, AccessServerEventHandler>();
        builder.AddNotificationAsyncHandler<UserGroupWithUsersSavedNotification, AccessServerEventHandler>();
        builder.AddNotificationAsyncHandler<UserGroupDeletedNotification, AccessServerEventHandler>();
        builder.AddNotificationAsyncHandler<UserSavedNotification, AccessServerEventHandler>();
        builder.AddNotificationAsyncHandler<ContentMovedNotification, AccessServerEventHandler>();
        builder.AddNotificationAsyncHandler<ContentMovedToRecycleBinNotification, AccessServerEventHandler>();
        builder.AddNotificationAsyncHandler<ContentDeletedNotification, AccessServerEventHandler>();
    }

    /// <summary>
    /// Adapts <see cref="IDbContextFactory{TDerived}"/> (registered by <c>AddUmbracoDbContext</c>) to
    /// <see cref="IDbContextFactory{AdvancedPermissionsDbContext}"/> so that singleton services can create
    /// short-lived DbContext instances without depending on a specific provider.
    /// </summary>
    /// <typeparam name="TDerived">The provider-specific DbContext type (SQL Server or SQLite).</typeparam>
    private sealed class DbContextFactoryAdapter<TDerived>(
        IDbContextFactory<TDerived> innerFactory)
        : IDbContextFactory<AdvancedPermissionsDbContext>
        where TDerived : AdvancedPermissionsDbContext
    {
        /// <inheritdoc />
        public AdvancedPermissionsDbContext CreateDbContext() => innerFactory.CreateDbContext();
    }
}
