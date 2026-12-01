# Enlace a la política de privacidad

1. Inicia el CRM de pruebas con `POLITICA_PRIVACIDAD_URL` apuntando a una URL HTTPS de prueba.
2. Abre `/login` sin sesión. El enlace «Política de privacidad» debe estar visible debajo del formulario y apuntar a esa URL.
3. Inicia sesión y abre Configuración. Verifica que el enlace siga visible y apunte a la misma URL.
4. Reinicia el CRM con la variable vacía o con una URL sin HTTPS. Verifica que ambas pantallas carguen y que el enlace no aparezca.
